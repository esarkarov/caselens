import { signInNotice } from '../utils/sign-in-reason';

/** Why the person is here, from a fixed list; an unknown value shows nothing and is never printed. */
export function SignInNotice({ reason }: Readonly<{ reason: unknown }>) {
  const notice = signInNotice(reason);
  if (notice === null) return null;
  return (
    <p
      role="status"
      className="rounded-control border-[1.5px] border-field bg-pane p-3 text-body text-ink"
    >
      {notice}
    </p>
  );
}
