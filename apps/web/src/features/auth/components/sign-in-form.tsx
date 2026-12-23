'use client';

import { useRouter } from 'next/navigation';
import { useId, useState, type SubmitEvent } from 'react';

import { ApiError, tooManyRequestsWait } from '@/shared/api-client';
import { Button } from '@/shared/ui/button';

import { useSignIn } from '../queries';

const FIELD = 'rounded-md border border-slate-400 p-2 text-sm';

export function SignInForm() {
  const router = useRouter();
  const signIn = useSignIn();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const emailId = useId();
  const passwordId = useId();

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    signIn.mutate(
      { email, password },
      {
        onSuccess: () => {
          router.push('/cases');
        },
      },
    );
  };

  const rejected = signIn.error instanceof ApiError && signIn.error.status === 401;
  // The same words for every email, so the limit says nothing about whether an account exists.
  const wait = tooManyRequestsWait(signIn.error);
  const problem =
    wait !== null
      ? `Too many sign-in attempts. Nothing was checked. Try again ${wait}.`
      : rejected
        ? 'The email or password is incorrect.'
        : 'Sign-in failed. Try again.';

  return (
    <form className="flex flex-col gap-3" onSubmit={submit}>
      <label htmlFor={emailId} className="text-sm font-medium">
        Email
      </label>
      <input
        id={emailId}
        className={FIELD}
        type="email"
        autoComplete="username"
        required
        value={email}
        onChange={(event) => {
          setEmail(event.target.value);
        }}
      />
      <label htmlFor={passwordId} className="text-sm font-medium">
        Password
      </label>
      <input
        id={passwordId}
        className={FIELD}
        type="password"
        autoComplete="current-password"
        required
        value={password}
        onChange={(event) => {
          setPassword(event.target.value);
        }}
      />
      <Button type="submit" disabled={signIn.isPending}>
        Sign in
      </Button>
      {signIn.error ? (
        <p role="alert" className="text-sm text-red-800">
          {problem}
        </p>
      ) : null}
    </form>
  );
}
