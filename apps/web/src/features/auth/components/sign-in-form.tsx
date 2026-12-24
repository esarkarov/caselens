'use client';

import { useRouter } from 'next/navigation';
import { useId, useState, type SubmitEvent } from 'react';

import { ApiError, tooManyRequestsWait } from '@/shared/api-client';
import { Button } from '@/shared/ui/button';
import { FIELD, FIELD_LABEL } from '@/shared/ui/field';

import { useSignIn } from '../queries';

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
      <label htmlFor={emailId} className={FIELD_LABEL}>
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
      <label htmlFor={passwordId} className={FIELD_LABEL}>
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
        <p role="alert" className="text-body text-bad">
          {problem}
        </p>
      ) : null}
    </form>
  );
}
