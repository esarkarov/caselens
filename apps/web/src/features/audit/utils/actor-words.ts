import type { AuditEntry } from '@caselens/contracts';

import { AUTHOR_LABELS } from '@/entities/session/rules';

import type { Actor } from '../models/timeline-step';

export const actorName = ({ actor }: AuditEntry): string => actor?.name ?? 'System';

export function actorWords(actor: Actor): string {
  switch (actor.kind) {
    case 'user':
      return actor.name === null ? 'A person' : `${actor.name} (person)`;
    case 'agent':
    case 'caselens':
    case 'unknown':
      return AUTHOR_LABELS[actor.kind];
    case 'system':
      return 'System';
  }
}
