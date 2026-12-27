import type { Metadata } from 'next';

import { SignInForm, SignInNotice } from '@/features/auth';
import { Logo } from '@/shared/ui/logo';

export const metadata: Metadata = { title: 'Sign in' };

export default async function SignInPage({
  searchParams,
}: Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>) {
  const { reason } = await searchParams;
  return (
    <main
      id="content"
      tabIndex={-1}
      className="mx-auto flex w-full max-w-[26rem] flex-col gap-6 px-4.5 py-16 outline-none sm:py-24"
    >
      <p className="flex items-center gap-2.5 text-queue-subject font-bold text-ink">
        <Logo margin="fill-accent" />
        CaseLens
      </p>
      <h1 className="text-page-title">Sign in</h1>
      <SignInNotice reason={reason} />
      <SignInForm />
    </main>
  );
}
