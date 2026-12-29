import { readFileSync } from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { REPO_ROOT } from './fixture-repo';

/**
 * The settings page says what each role may do. Neither side may import the other, so this runs
 * the server's own rules, with everything they import replaced, and compares what they answer.
 */
type Module = Readonly<Record<string, unknown>>;

const ROLES = ['tier1', 'tier2', 'manager', 'admin'] as const;
type Role = (typeof ROLES)[number];

const API = 'apps/api/src/features';
const WEB = 'apps/web/src/features';
const LIMIT = 5000;
const LIMITS = Object.fromEntries(ROLES.map((role) => [role, LIMIT]));

/** Stands for any import a rule does not depend on: every property and every call is itself. */
const anything: unknown = new Proxy(() => undefined, {
  get: (_target, key) => (key === Symbol.toPrimitive ? () => 'anything' : anything),
  apply: () => anything,
});

function load(file: string, imports: Readonly<Record<string, Module>> = {}): Module {
  const { outputText } = ts.transpileModule(readFileSync(path.join(REPO_ROOT, file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2024 },
  });
  const exported: Module = {};
  vm.runInNewContext(outputText, {
    exports: exported,
    require: (name: string) => imports[name] ?? anything,
  });
  return exported;
}

const call = (module: Module, name: string, ...values: readonly unknown[]): unknown => {
  const found = module[name];
  if (typeof found !== 'function') throw new Error(`${name} is not a function of the server`);
  return Reflect.apply(found, undefined, values);
};

const FORBIDDEN = 'forbidden';
const errors = {
  forbidden: () => new Error(FORBIDDEN),
  notFound: () => new Error('not_found'),
  conflict: () => new Error('conflict'),
  validationFailed: () => new Error('validation_failed'),
};
const platform = {
  '../../platform/errors': errors,
  '../../platform/member-name': { shownMemberName: (name: string) => name },
};

const principalOf = (role: Role) => ({ organizationId: 'org', userId: 'me', role });

/** What the read answered, or null when the server refuses the role. */
async function unlessForbidden<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (error) {
    if (String(error).includes(FORBIDDEN)) return null;
    throw error;
  }
}

async function casesOf(role: Role): Promise<string> {
  const row = (id: string, assigneeUserId: string) => ({
    id,
    assigneeUserId,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  });
  const rows = [row('mine', 'me'), row('theirs', 'someone')];
  const repository = {
    list: (_organizationId: string, filter: { assigneeUserId?: string }) =>
      Promise.resolve(
        rows.filter(
          ({ assigneeUserId }) =>
            filter.assigneeUserId === undefined || assigneeUserId === filter.assigneeUserId,
        ),
      ),
    findById: (_organizationId: string, id: string) =>
      Promise.resolve(rows.find((one) => one.id === id)),
  };
  const service = call(
    load(`${API}/cases/service.ts`, {
      ...platform,
      './repository': { createCasesRepository: () => repository },
    }),
    'createCasesService',
  ) as {
    list: (principal: unknown, query: unknown) => Promise<{ items: { id: string }[] }>;
    getVisible: (principal: unknown, id: string) => Promise<unknown>;
  };
  const listed = await unlessForbidden(() => service.list(principalOf(role), { limit: 10 }));
  const opened = await unlessForbidden(() =>
    service.getVisible(principalOf(role), 'theirs').then(
      () => true,
      (error: unknown) => {
        if (String(error).includes('not_found')) return false;
        throw error;
      },
    ),
  );
  expect(listed === null).toBe(opened === null);
  if (listed === null) return 'no';
  expect(listed.items).toHaveLength(opened === true ? 2 : 1);
  return opened === true ? 'every_case' : 'assigned_cases';
}

const decisions = load(`${API}/actions/decide-action.ts`, {
  './registry': {
    validateOffer: (offer: { amountMinor: number }) => ({
      ok: true,
      action: { actionId: 'issueRefund', args: { amountMinor: offer.amountMinor } },
    }),
  },
});

async function refundOf(role: Role): Promise<string> {
  // Every refund starts from a case, so a role without cases has none, whatever its limit.
  if ((await casesOf(role)) === 'no') return 'no';
  const outcome = (amountMinor: number) =>
    (
      call(decisions, 'decideAction', {
        caseStatus: 'open',
        role,
        offer: { amountMinor },
        order: { totalMinor: LIMIT * 10 },
        committedRefundMinor: 0,
        limits: LIMITS,
      }) as { outcome: string }
    ).outcome;
  expect(outcome(LIMIT + 1)).not.toBe('execute');
  return outcome(LIMIT) === 'execute' ? 'up_to_limit' : 'no';
}

function approveOf(role: Role): Promise<string> {
  expect(call(decisions, 'canDecideApproval', role, LIMITS, LIMIT + 1)).toBe(false);
  return Promise.resolve(
    call(decisions, 'canDecideApproval', role, LIMITS, LIMIT) === true ? 'up_to_limit' : 'no',
  );
}

async function policiesOf(role: Role): Promise<string> {
  const service = call(
    load(`${API}/policy/service.ts`, {
      ...platform,
      './repository': {
        createPolicyRepository: () => ({ listVersions: () => Promise.resolve([]) }),
      },
    }),
    'createPolicyService',
  ) as { list: (principal: unknown) => Promise<unknown> };
  return (await unlessForbidden(() => service.list(principalOf(role)))) === null ? 'no' : 'yes';
}

async function usageOf(role: Role): Promise<string> {
  let startedBy: unknown = 'not asked';
  const service = call(
    load(`${API}/usage/service.ts`, {
      ...platform,
      './repository': {
        selectUsageRows: (_db: unknown, _org: unknown, filter: { startedBy?: string }) => {
          ({ startedBy } = filter);
          return Promise.resolve([]);
        },
      },
    }),
    'createUsageService',
  ) as { read: (principal: unknown, query: unknown) => Promise<unknown> };
  const days = { from: '2026-12-01', to: '2026-12-02' };
  if ((await unlessForbidden(() => service.read(principalOf(role), days))) === null) return 'no';
  expect(startedBy).toBe(startedBy === undefined ? undefined : 'me');
  return startedBy === undefined ? 'every_run' : 'own_runs';
}

async function auditOf(role: Role): Promise<string> {
  const stored = {
    row: {
      id: 'entry',
      createdAt: new Date(0),
      type: 'action.executed',
      actorUserId: null,
      subjectType: 'action',
      details: {},
    },
    actorName: null,
    caseId: null,
  };
  const reader = call(
    load(`${API}/audit/reader.ts`, {
      ...platform,
      './repository': { selectAuditEntries: () => Promise.resolve([stored]) },
      './details': { readableDetails: () => ({ actionId: 'issueRefund' }) },
    }),
    'createAuditReader',
    {},
    {},
  ) as {
    listForOrganization: (
      principal: unknown,
      query: unknown,
    ) => Promise<{ items: { details: object }[] }>;
  };
  const read = await unlessForbidden(() =>
    reader.listForOrganization(principalOf(role), { limit: 10 }),
  );
  if (read === null) return 'no';
  return Object.keys(read.items[0]?.details ?? {}).length === 0 ? 'without_details' : 'yes';
}

async function membersOf(role: Role): Promise<string> {
  const target = { id: 'member', userId: 'someone', name: 'A', email: 'a', role: 'tier1' };
  const service = call(
    load(`${API}/organizations/members.ts`, platform),
    'createMembersService',
    { transaction: (run: (tx: unknown) => unknown) => run({}) },
    {
      members: {
        listMembers: () => Promise.resolve([]),
        lockMembersForRoleChange: () => Promise.resolve([target]),
        setMemberRole: () => Promise.resolve(),
      },
      audit: { append: () => Promise.resolve() },
    },
  ) as {
    list: (principal: unknown) => Promise<unknown>;
    changeRole: (principal: unknown, id: string, to: string, request: string) => Promise<unknown>;
  };
  const listed = await unlessForbidden(() => service.list(principalOf(role)));
  const changed = await unlessForbidden(() =>
    service.changeRole(principalOf(role), 'member', 'tier2', 'request'),
  );
  expect(listed === null).toBe(changed === null);
  return listed === null ? 'no' : 'yes';
}

const SERVER: Readonly<Record<string, (role: Role) => Promise<string>>> = {
  cases: casesOf,
  refund: refundOf,
  approve: approveOf,
  policies: policiesOf,
  usage: usageOf,
  audit: auditOf,
  members: membersOf,
};

const stated = load(`${WEB}/settings/constants/role-permissions.ts`).ROLE_PERMISSIONS as readonly {
  readonly id: string;
  readonly access: Readonly<Record<Role, string>>;
}[];

describe('what the settings page says about roles', () => {
  it('has a rule of the server behind every row', () => {
    expect(stated.map(({ id }) => id).sort()).toEqual(Object.keys(SERVER).sort());
  });

  it.each(Object.keys(SERVER).flatMap((id) => ROLES.map((role) => [id, role] as const)))(
    '%s: the page and the server agree on %s',
    async (id, role) => {
      const row = stated.find((one) => one.id === id);

      expect(row?.access[role]).toBe(await SERVER[id]?.(role));
    },
  );
});

describe('what the audit page can name', () => {
  it('has every type whose details the server lets a reader see', () => {
    const source = readFileSync(path.join(REPO_ROOT, `${API}/audit/details.ts`), 'utf8');
    const types = Array.from(
      source.matchAll(/\[\s*'([a-z]+\.[a-z_]+)',\s*(?:z\.|[A-Z])/g),
      ([, type]) => type,
    );
    const { AUDIT_TYPES } = load(`${WEB}/audit/utils/audit-words.ts`);

    expect(types.length).toBeGreaterThan(10);
    expect(AUDIT_TYPES).toEqual(expect.arrayContaining(types));
  });
});
