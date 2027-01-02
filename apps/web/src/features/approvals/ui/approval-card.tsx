'use client';

import type { ApprovalItem, PolicyVersionSummary } from '@caselens/contracts';
import type { ReactNode } from 'react';

import { REQUEST_COLUMNS, REQUEST_FRAME } from '../constants/request-layout';
import { RequestDetails } from './request-details';
import { RequestEffect } from './request-effect';
import { RequestPolicy } from './request-policy';

export interface ApprovalCardProps {
  readonly approvalRequest: ApprovalItem;
  readonly policies: readonly PolicyVersionSummary[] | undefined;
  /** The decision panel of a waiting request. */
  readonly children?: ReactNode;
}

/** One request as the server stored it. Text the agent wrote, such as a card title, is not here. */
export function ApprovalCard({ approvalRequest, policies, children }: ApprovalCardProps) {
  return (
    <li className={REQUEST_FRAME}>
      <article className={REQUEST_COLUMNS}>
        <div className="min-w-0">
          <RequestEffect approvalRequest={approvalRequest} />
          <RequestPolicy approvalRequest={approvalRequest} policies={policies} />
          <RequestDetails approvalRequest={approvalRequest} />
        </div>
        {children}
      </article>
    </li>
  );
}
