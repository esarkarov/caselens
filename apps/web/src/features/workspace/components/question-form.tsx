'use client';

import { useEffect, useId, useRef, useState, type SubmitEvent } from 'react';

import { useUnsentWarning } from '@/features/auth';
import { Button } from '@/shared/ui/button';
import { FIELD, FIELD_LABEL } from '@/shared/ui/field';
import { Modal, ModalActions, ModalCancel } from '@/shared/ui/modal';

import { hasUnsentReply } from '../utils/passages';

export interface QuestionFormProps {
  /** A run works: the question can be typed but not sent. */
  readonly busy: boolean;
  /** The question is on its way to the server. */
  readonly starting: boolean;
  readonly onAsk: (content: string, onStarted: () => void) => void;
}

export function QuestionForm({ busy, starting, onAsk }: QuestionFormProps) {
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const confirmed = useRef(false);
  const button = useRef<HTMLButtonElement>(null);
  const fieldId = useId();
  const content = question.trim();
  useUnsentWarning(content !== '');

  const reason = busy
    ? 'A run is in progress.'
    : content === ''
      ? 'Type a question to start a run.'
      : null;

  // After a confirmation the dialog leaves the focus alone; it goes back once the dialog is gone.
  useEffect(() => {
    if (asking || !confirmed.current) return;
    confirmed.current = false;
    button.current?.focus();
  }, [asking]);

  const send = () => {
    if (reason !== null || starting) return;
    onAsk(content, () => {
      // What was typed while the question was being sent stays.
      setQuestion((now) => (now.trim() === content ? '' : now));
    });
  };

  const submit = (event: SubmitEvent) => {
    event.preventDefault();
    if (reason === null && !starting && hasUnsentReply()) setAsking(true);
    else send();
  };

  return (
    <>
      <form className="mt-3 flex flex-col items-start gap-2" onSubmit={submit}>
        <label htmlFor={fieldId} className={FIELD_LABEL}>
          Question for the agent
        </label>
        <textarea
          id={fieldId}
          className={`${FIELD} w-full`}
          rows={3}
          maxLength={4000}
          value={question}
          onChange={(event) => {
            setQuestion(event.target.value);
          }}
        />
        <Button
          ref={button}
          type="submit"
          pending={starting}
          pendingWords="Starting…"
          {...(reason === null || starting ? {} : { disabledReason: reason })}
        >
          Investigate
        </Button>
      </form>
      <Modal
        open={asking}
        title="Start a new run?"
        description="Your changes to the reply may be replaced."
        onDismiss={() => {
          setAsking(false);
        }}
        focusAfterDismiss={() => button.current?.focus()}
      >
        <ModalActions>
          <ModalCancel>Stay</ModalCancel>
          <Button
            onClick={() => {
              confirmed.current = true;
              setAsking(false);
              send();
            }}
          >
            Start run
          </Button>
        </ModalActions>
      </Modal>
    </>
  );
}
