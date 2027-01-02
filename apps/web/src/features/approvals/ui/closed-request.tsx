'use client';

import { CLOSED_REASON_WORDS } from '../constants/decision-words';
import type { ClosedReason } from '../models/decision';
import { DecisionPanelFrame } from './decision-panel-frame';

interface ClosedRequestProps {
  reason: ClosedReason;
}

export function ClosedRequest({ reason }: Readonly<ClosedRequestProps>) {
  return (
    <DecisionPanelFrame title="No decision to make" isActive={false}>
      <p>{CLOSED_REASON_WORDS[reason]}</p>
    </DecisionPanelFrame>
  );
}
