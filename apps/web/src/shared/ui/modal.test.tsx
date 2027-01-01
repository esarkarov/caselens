import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';

import { Button } from './button';
import { Modal, ModalActions, ModalCancel } from './modal';

function Page({ answersAtOnce = false }: Readonly<{ answersAtOnce?: boolean }>) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        onClick={() => {
          setOpen(true);
        }}
      >
        Ask
      </Button>
      <p tabIndex={-1}>Answer</p>
      <Modal
        open={open}
        title="Run it?"
        description="It runs at once."
        onDismiss={() => {
          setOpen(false);
        }}
      >
        <ModalActions>
          <ModalCancel />
          <Button
            onClick={() => {
              setOpen(false);
              if (!answersAtOnce) return;
              queueMicrotask(() => {
                screen.getByText('Answer').focus();
              });
            }}
          >
            Run
          </Button>
        </ModalActions>
      </Modal>
    </>
  );
}

const confirm = async () => {
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Ask' }));
  await user.click(screen.getByRole('button', { name: 'Run' }));
};

describe('Modal after a confirmation', () => {
  it('gives the focus back to what opened it', async () => {
    render(<Page />);

    await confirm();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Ask' })).toHaveFocus();
    });
  });

  it('leaves the focus where an answer has already taken it', async () => {
    render(<Page answersAtOnce />);

    await confirm();
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(screen.getByText('Answer')).toHaveFocus();
  });
});
