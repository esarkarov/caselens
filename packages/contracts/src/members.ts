import { z } from 'zod';

import { UserId } from './ids';
import { Role } from './roles';

const MEMBERS_MAX = 500;

/** A member row's id, bounded like `UserId`. */
const MemberId = z.string().min(1).max(128);

/** One person's membership in the caller's organization, with one of the four product roles. */
export const Member = z.strictObject({
  id: MemberId,
  userId: UserId,
  name: z.string().max(200),
  email: z.string().min(1).max(320),
  role: Role,
});
export type Member = z.infer<typeof Member>;

/** Every member, without paging; an organization with more answers `400`, never a cut list. */
export const ListMembersResponse = z.strictObject({
  members: z.array(Member).max(MEMBERS_MAX),
});
export type ListMembersResponse = z.infer<typeof ListMembersResponse>;

export const MemberParams = z.strictObject({ id: MemberId });
export type MemberParams = z.infer<typeof MemberParams>;

export const UpdateMemberRequest = z.strictObject({ role: Role });
export type UpdateMemberRequest = z.infer<typeof UpdateMemberRequest>;

export const MemberResponse = z.strictObject({ member: Member });
export type MemberResponse = z.infer<typeof MemberResponse>;
