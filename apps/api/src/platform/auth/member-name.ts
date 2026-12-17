/** The longest member name a response carries, as `UsageRow.name` in `contracts` bounds it. */
export const MEMBER_NAME_MAX = 200;

const ELLIPSIS = '…';

/** A stored name as responses show it: cut to the bound, never splitting a character. */
export function shownMemberName(name: string): string {
  if (name.length <= MEMBER_NAME_MAX) return name;
  let cut = '';
  for (const character of name) {
    if (cut.length + character.length > MEMBER_NAME_MAX - ELLIPSIS.length) break;
    cut += character;
  }
  return `${cut}${ELLIPSIS}`;
}

/** Refuses a name no response could carry whole, before it is stored. */
export function assertMemberName(name: string): void {
  if (name.length > MEMBER_NAME_MAX) {
    throw new Error(`A member name may hold at most ${String(MEMBER_NAME_MAX)} characters`);
  }
}
