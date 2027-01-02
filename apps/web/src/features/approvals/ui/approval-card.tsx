'use client';

import type { PolicyVersionSummary } from '@caselens/contracts';
import type { ReactNode } from 'react';

import { REQUEST_COLUMNS, REQUEST_FRAME } from '../constants/request-layout';
import type { ApprovalRequest } from '../models/approval-request';
import { RequestDetails } from './request-details';
import { RequestEffect } from './request-effect';
import { RequestPolicy } from './request-policy';

interface ApprovalCardProps {
  approvalRequest: ApprovalRequest;
  policies: readonly PolicyVersionSummary[] | undefined;
  children?: ReactNode;
}

export function ApprovalCard({ approvalRequest, policies, children }: Readonly<ApprovalCardProps>) {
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
