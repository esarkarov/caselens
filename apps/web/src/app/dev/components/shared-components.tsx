'use client';

import { useId, useState } from 'react';

import { Button } from '@/shared/ui/button';
import { FIELD, FIELD_LABEL } from '@/shared/ui/field';
import { Modal, ModalCancel } from '@/shared/ui/modal';
import { Notice } from '@/shared/ui/notice';
import { ReasonDialog } from '@/shared/ui/reason-dialog';
import { RequestProblem } from '@/shared/ui/request-problem';
import { ScrollRegion } from '@/shared/ui/scroll-region';
import { TABLE, TABLE_CELL, TABLE_HEAD_ROW, TABLE_ROW } from '@/shared/ui/table';

const NOTICES = [
  { id: 1, tone: 'success', text: 'Refund approved. The server ran it.' },
  { id: 2, tone: 'progress', text: 'Sending the approval…' },
  { id: 3, tone: 'problem', text: 'The approval was not recorded. Try again.' },
] as const;

const ROWS = [
  ['ord_8f3a21', 'Late delivery', 'Waiting for approval', 'USD 42.00'],
  ['ord_77c0b4', 'Damaged item', 'Approved', 'USD 18.00'],
] as const;

/** Development only: the product's shared components in their states, for both themes. */
export function SharedComponents() {
  const fieldId = useId();
  const [dialog, setDialog] = useState<'modal' | 'reason' | null>(null);
  const close = () => {
    setDialog(null);
  };

  return (
    <section aria-labelledby="shared-components" className="flex flex-col gap-6">
      <h2 id="shared-components" className="text-view-heading">
        Shared components
      </h2>

      <div className="flex flex-col gap-3">
        <h3 className="text-passage-heading">Buttons</h3>
        <div className="flex flex-wrap items-start gap-3">
          <Button>Approve refund</Button>
          <Button variant="outline">Reject</Button>
          <Button variant="quiet">Cancel</Button>
          <Button size="small">Small primary</Button>
          <Button variant="outline" size="small">
            Small outline
          </Button>
          <Button disabled>Disabled</Button>
        </div>
        <div className="flex flex-col items-start gap-1">
          <Button disabledReason="Only a manager can approve a refund above USD 100.00.">
            Approve refund
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <h3 className="text-passage-heading">Notices</h3>
        {NOTICES.map((notice) => (
          <Notice key={notice.id} label={`Example ${notice.tone} notice`} notice={notice} />
        ))}
        <RequestProblem error={new Error('example')} />
      </div>

      <div className="flex flex-col gap-3">
        <h3 className="text-passage-heading">Field</h3>
        <div className="flex max-w-sm flex-col gap-1">
          <label htmlFor={fieldId} className={FIELD_LABEL}>
            Reason
          </label>
          <input id={fieldId} className={FIELD} defaultValue="Customer sent a photo." />
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <h3 className="text-passage-heading">Table in a scroll region</h3>
        <ScrollRegion label="Example requests">
          <table className={TABLE}>
            <thead>
              <tr className={TABLE_HEAD_ROW}>
                <th scope="col" className={TABLE_CELL}>
                  Order
                </th>
                <th scope="col" className={TABLE_CELL}>
                  Reason
                </th>
                <th scope="col" className={TABLE_CELL}>
                  Status
                </th>
                <th scope="col" className={TABLE_CELL}>
                  Amount
                </th>
              </tr>
            </thead>
            <tbody>
              {ROWS.map(([order, reason, status, amount]) => (
                <tr key={order} className={TABLE_ROW}>
                  <td className={`${TABLE_CELL} font-mono text-label`}>{order}</td>
                  <td className={TABLE_CELL}>{reason}</td>
                  <td className={TABLE_CELL}>{status}</td>
                  <td className={TABLE_CELL}>{amount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      </div>

      <div className="flex flex-col gap-3">
        <h3 className="text-passage-heading">Dialogs</h3>
        <div className="flex flex-wrap gap-3">
          <Button
            variant="outline"
            onClick={() => {
              setDialog('modal');
            }}
          >
            Open the example dialog
          </Button>
          <Button
            variant="outline"
            onClick={() => {
              setDialog('reason');
            }}
          >
            Open the reason dialog
          </Button>
        </div>
        <Modal
          open={dialog === 'modal'}
          title="Approve this refund?"
          description="The server checks your limit, then runs the refund."
          onDismiss={close}
        >
          <div className="flex justify-end gap-3">
            <ModalCancel />
            <Button onClick={close}>Approve</Button>
          </div>
        </Modal>
        <ReasonDialog
          open={dialog === 'reason'}
          title="Reject this request?"
          description="The requester sees your reason."
          confirmLabel="Reject"
          onConfirm={close}
          onDismiss={close}
        />
      </div>
    </section>
  );
}
