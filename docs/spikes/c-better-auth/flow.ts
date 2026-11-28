// Spike C flow through the same-origin web rewrite (http://127.0.0.1:3000/api/*).
const WEB = 'http://127.0.0.1:3000';
const report: Record<string, unknown> = {};

async function call(path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) {
  const res = await fetch(`${WEB}${path}`, {
    method: init.method ?? (init.body ? 'POST' : 'GET'),
    headers: {
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(init.cookie ? { cookie: init.cookie } : {}),
      origin: WEB,
    },
    ...(init.body ? { body: JSON.stringify(init.body) } : {}),
  });
  const setCookies = res.headers.getSetCookie();
  const cookie = setCookies.map((c) => c.split(';')[0]).join('; ');
  const text = await res.text();
  let json: unknown = text;
  try {
    json = JSON.parse(text);
  } catch {
    /* not json */
  }
  return { status: res.status, json: json as Record<string, any>, setCookies, cookie };
}

const stamp = Date.now();
const owner = await call('/api/v1/auth/sign-up/email', {
  body: { email: `owner-${stamp}@example.test`, password: 'correct-horse-battery', name: 'Owner' },
});
report.signUp = {
  status: owner.status,
  setCookieAttributes: owner.setCookies.map((c) =>
    c
      .split(';')
      .slice(1)
      .map((s) => s.trim()),
  ),
};
const ownerCookie = owner.cookie;

report.meBeforeOrg = (await call('/api/v1/me', { cookie: ownerCookie })).status;

const org = await call('/api/v1/auth/organization/create', {
  body: { name: 'Acme Support', slug: `acme-${stamp}` },
  cookie: ownerCookie,
});
report.createOrg = { status: org.status, id: org.json.id };
const setActive = await call('/api/v1/auth/organization/set-active', {
  body: { organizationId: org.json.id },
  cookie: ownerCookie,
});
const ownerCookie2 = setActive.cookie ? `${ownerCookie}; ${setActive.cookie}` : ownerCookie;
report.ownerPrincipal = (await call('/api/v1/me', { cookie: ownerCookie2 })).json;

const agent = await call('/api/v1/auth/sign-up/email', {
  body: { email: `agent-${stamp}@example.test`, password: 'correct-horse-battery', name: 'Agent' },
});
const added = await call('/api/v1/spike/add-member', {
  body: { userId: agent.json.user.id, role: 'tier1' },
  cookie: ownerCookie2,
});
report.addMember = { status: added.status, role: added.json.role };
const agentActive = await call('/api/v1/auth/organization/set-active', {
  body: { organizationId: org.json.id },
  cookie: agent.cookie,
});
const agentCookie = agentActive.cookie ? `${agent.cookie}; ${agentActive.cookie}` : agent.cookie;
report.tier1Principal = (await call('/api/v1/me', { cookie: agentCookie })).json;

const updated = await call('/api/v1/auth/organization/update-member-role', {
  body: { memberId: added.json.id, role: ['tier1', 'manager'] },
  cookie: ownerCookie2,
});
report.multiRoleUpdate = { status: updated.status, storedRole: updated.json.role ?? updated.json };
report.multiRolePrincipalStatus = (await call('/api/v1/me', { cookie: agentCookie })).status;
report.anonymous = (await call('/api/v1/me')).status;

process.stdout.write(JSON.stringify(report, null, 2) + '\n');
