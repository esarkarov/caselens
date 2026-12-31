'use client';

import { CircleAlert } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState, type ChangeEvent, type SubmitEvent } from 'react';
import { useForm, type UseFormRegisterReturn } from 'react-hook-form';

import { Button } from '@/shared/ui/button';
import { cn } from '@/shared/ui/cn';
import { FIELD, FIELD_LABEL } from '@/shared/ui/field';
import { FOCUS_RING, FOCUS_RING_ANY } from '@/shared/ui/focus-ring';
import { schemaResolver } from '@/shared/utils/schema-resolver';

import { signInProblem } from '../api/sign-in-problem';
import { useSignIn } from '../hooks/use-sign-in';
import { Credentials } from '../schemas/credentials';

/** Hidden on every visit, a page that the browser kept and brings back included. */
function usePasswordShown() {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const hide = () => {
      setShown(false);
    };
    window.addEventListener('pageshow', hide);
    return () => {
      window.removeEventListener('pageshow', hide);
    };
  }, []);
  return [shown, setShown] as const;
}

/**
 * A field without its `name`: a form that is sent before React is ready would otherwise put the
 * password in the address. The fields are uncontrolled, so what the browser filled in before that
 * moment stays: React Hook Form reads such a field and does not write its default into it.
 */
const withoutName = ({ name, ref, onChange }: UseFormRegisterReturn) => ({
  ref,
  onChange: (event: ChangeEvent<HTMLInputElement>) => {
    void onChange({ target: { name, value: event.target.value }, type: event.type });
  },
});

export function SignInForm() {
  const router = useRouter();
  const signIn = useSignIn();
  const { register, handleSubmit, setValue } = useForm<Credentials>({
    defaultValues: { email: '', password: '' },
    resolver: schemaResolver(Credentials),
  });
  const password = withoutName(register('password'));
  // Set at once: `busy` follows only with the next render, too late for a second submit.
  const sending = useRef(false);
  const [shown, setShown] = usePasswordShown();
  const emailId = useId();
  const passwordId = useId();
  const problemId = useId();
  const passwordField = useRef<HTMLInputElement>(null);
  const alert = useRef<HTMLParagraphElement>(null);

  const { error } = signIn;
  const problem = error === null ? null : signInProblem(error, globalThis.location.origin);
  const wrongFields = problem?.about === 'credentials';
  // A success stays busy until the next page is there.
  const busy = signIn.isPending || signIn.isSuccess;

  useEffect(() => {
    if (error === null) return;
    (wrongFields ? passwordField : alert).current?.focus();
  }, [error, wrongFields]);

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (busy || sending.current) return;
    sending.current = true;
    void handleSubmit((credentials) => {
      signIn.mutate(credentials, {
        onSuccess: () => {
          router.push('/cases');
        },
        onError: (reason) => {
          if (signInProblem(reason, '').about === 'credentials') setValue('password', '');
        },
        onSettled: () => {
          sending.current = false;
        },
      });
    })(event);
  };

  const fieldState = wrongFields ? { 'aria-invalid': true, 'aria-describedby': problemId } : {};

  return (
    <form className="flex flex-col gap-5" onSubmit={submit}>
      {problem === null ? null : (
        <p
          ref={alert}
          id={problemId}
          role="alert"
          tabIndex={-1}
          className={cn(
            'flex items-start gap-2 rounded-control border-[1.5px] border-bad bg-sheet p-3 text-body text-ink',
            FOCUS_RING_ANY,
          )}
        >
          <CircleAlert
            aria-hidden="true"
            className="mt-1 size-4 shrink-0 text-bad"
            strokeWidth={1.7}
          />
          <span className="min-w-0 wrap-anywhere">{problem.text}</span>
        </p>
      )}
      <div className="flex flex-col gap-1.5">
        <label htmlFor={emailId} className={FIELD_LABEL}>
          Email
        </label>
        <input
          id={emailId}
          className={cn(FIELD, 'min-h-11')}
          type="email"
          autoComplete="username"
          required
          {...withoutName(register('email'))}
          {...fieldState}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={passwordId} className={FIELD_LABEL}>
          Password
        </label>
        <input
          ref={(input) => {
            password.ref(input);
            passwordField.current = input;
          }}
          id={passwordId}
          className={cn(FIELD, 'min-h-11')}
          type={shown ? 'text' : 'password'}
          autoComplete="current-password"
          autoCapitalize="none"
          spellCheck={false}
          required
          onChange={password.onChange}
          {...fieldState}
        />
        <button
          type="button"
          onMouseDown={(event) => {
            // The focus stays in the field the person is typing in.
            event.preventDefault();
          }}
          onClick={() => {
            setShown((value) => !value);
          }}
          className={`min-h-8 self-start rounded-control text-label font-semibold text-accent underline underline-offset-4 hover:text-accenth ${FOCUS_RING}`}
        >
          {shown ? 'Hide password' : 'Show password'}
        </button>
      </div>
      <Button type="submit" aria-disabled={busy || undefined}>
        {busy ? 'Signing in…' : 'Sign in'}
      </Button>
    </form>
  );
}
