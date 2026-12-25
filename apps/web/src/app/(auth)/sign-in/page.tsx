import type { Metadata } from 'next';

import { SignInForm, SignInNotice } from '@/features/auth';

export const metadata: Metadata = { title: 'Sign in' };

export default async function SignInPage({
  searchParams,
}: Readonly<{ searchParams: Promise<Record<string, string | string[] | undefined>> }>) {
  const { reason } = await searchParams;
  return (
    <main
      id="content"
      tabIndex={-1}
      className="mx-auto flex max-w-sm flex-col gap-6 px-4 py-16 outline-none"
    >
      <h1 className="text-page-title">Sign in</h1>
      <SignInNotice reason={reason} />
      <SignInForm />
    </main>
  );
}
