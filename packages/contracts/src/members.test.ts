import { describe, expect, it } from 'vitest';

import {
  ListMembersResponse,
  Member,
  MemberParams,
  MemberResponse,
  UpdateMemberRequest,
} from './index';

const member = {
  id: globalThis.crypto.randomUUID(),
  userId: globalThis.crypto.randomUUID(),
  name: 'Avery Tier1',
  email: 'avery@example.com',
  role: 'tier1',
};

describe('Member', () => {
  it('holds the decided fields and nothing else', () => {
    expect(Member.parse(member)).toEqual(member);
    expect(Member.safeParse({ ...member, password: 'x' }).success).toBe(false);
    expect(Member.safeParse({ ...member, organizationId: 'o1' }).success).toBe(false);
  });

  it('takes the four product roles only', () => {
    for (const role of ['tier1', 'tier2', 'manager', 'admin']) {
      expect(Member.safeParse({ ...member, role }).success).toBe(true);
    }
    for (const role of ['owner', 'member', 'tier1,admin', '']) {
      expect(Member.safeParse({ ...member, role }).success).toBe(false);
    }
  });

  it('bounds its strings', () => {
    expect(Member.safeParse({ ...member, id: 'm'.repeat(128) }).success).toBe(true);
    expect(Member.safeParse({ ...member, id: 'm'.repeat(129) }).success).toBe(false);
    expect(Member.safeParse({ ...member, id: '' }).success).toBe(false);
    expect(Member.safeParse({ ...member, name: 'n'.repeat(200) }).success).toBe(true);
    expect(Member.safeParse({ ...member, name: 'n'.repeat(201) }).success).toBe(false);
    expect(Member.safeParse({ ...member, email: `${'e'.repeat(308)}@example.com` }).success).toBe(
      true,
    );
    expect(Member.safeParse({ ...member, email: `${'e'.repeat(309)}@example.com` }).success).toBe(
      false,
    );
    expect(Member.safeParse({ ...member, email: '' }).success).toBe(false);
  });
});

describe('ListMembersResponse', () => {
  it('holds at most 500 members, without paging', () => {
    const members = (count: number) => Array.from({ length: count }, () => member);

    expect(ListMembersResponse.safeParse({ members: members(500) }).success).toBe(true);
    expect(ListMembersResponse.safeParse({ members: members(501) }).success).toBe(false);
    expect(
      ListMembersResponse.safeParse({ members: [], nextCursor: null }).success,
      'no paging field',
    ).toBe(false);
  });
});

describe('MemberParams', () => {
  it('names the member by id, as /members/:id does', () => {
    expect(MemberParams.parse({ id: member.id })).toEqual({ id: member.id });
    expect(MemberParams.safeParse({ id: '' }).success).toBe(false);
    expect(MemberParams.safeParse({ memberId: member.id }).success).toBe(false);
  });
});

describe('UpdateMemberRequest', () => {
  it('is a strict role and nothing else', () => {
    expect(UpdateMemberRequest.parse({ role: 'tier2' })).toEqual({ role: 'tier2' });
    expect(UpdateMemberRequest.safeParse({}).success).toBe(false);
    expect(UpdateMemberRequest.safeParse({ role: 'owner' }).success).toBe(false);
    expect(UpdateMemberRequest.safeParse({ role: 'tier2', name: 'New name' }).success).toBe(false);
    expect(UpdateMemberRequest.safeParse({ role: ['tier2'] }).success).toBe(false);
  });
});

describe('MemberResponse', () => {
  it('wraps one member', () => {
    expect(MemberResponse.parse({ member })).toEqual({ member });
    expect(MemberResponse.safeParse(member).success).toBe(false);
  });
});
