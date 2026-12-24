import { signInNotice } from '../sign-in-reason';

/** Why the person is here, from a fixed list; an unknown value shows nothing and is never printed. */
export function SignInNotice({ reason }: Readonly<{ reason: unknown }>) {
  const notice = signInNotice(reason);
  if (notice === null) return null;
  return (
    <p role="status" className="rounded-md border border-slate-300 bg-slate-50 p-3 text-sm">
      {notice}
    </p>
  );
}
