import { CaseSummary, SCHEMA_VERSION, type Surface } from '@caselens/contracts';

import { CATALOG_VERSION, catalog } from './catalog';

const clip = (value: string, max: number): string => {
  const trimmed = value.trim();
  if (trimmed.length === 0) return '—';
  return trimmed.length > max ? `${trimmed.slice(0, max - 1)}…` : trimmed;
};

const humanize = (value: string): string => {
  const spaced = value.replaceAll('_', ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};

const textValue = (value: string) => ({ kind: 'text', text: clip(value, 500) });

const NOTICES = {
  model_off:
    'The AI model is switched off on this server. CaseLens made this view from the case record. It holds no analysis and no proposed action. Asking again gives the same view until the model is switched on.',
  view_failed:
    "CaseLens made this view from the case record, because the agent's view did not pass a check. It holds no analysis and no proposed action. You can ask again.",
} as const;

export interface FallbackOptions {
  readonly surfaceId: string;
  readonly rev?: number;
  /** Why CaseLens, not the agent, made the view. */
  readonly reason: keyof typeof NOTICES;
}

export function buildFallbackSurface(input: CaseSummary, options: FallbackOptions): Surface {
  const summary = CaseSummary.parse(input);
  const facts = [
    { label: 'Subject', value: textValue(summary.subject) },
    { label: 'Case type', value: textValue(humanize(summary.type)) },
    { label: 'Status', value: textValue(humanize(summary.status)) },
    { label: 'Customer', value: textValue(summary.customerRef) },
    ...(summary.orderRef === null ? [] : [{ label: 'Order', value: textValue(summary.orderRef) }]),
  ];

  const draft = {
    schemaVersion: SCHEMA_VERSION,
    catalogVersion: CATALOG_VERSION,
    surfaceId: options.surfaceId,
    rev: options.rev ?? 0,
    root: 'root',
    state: {},
    elements: {
      root: { id: 'root', type: 'Stack', children: ['heading', 'notice', 'facts'] },
      heading: {
        id: 'heading',
        type: 'Heading',
        props: { text: clip(`Case ${summary.externalRef}`, 200) },
      },
      notice: {
        id: 'notice',
        type: 'Card',
        props: { title: 'Automatic view unavailable', tone: 'warning' },
        children: ['notice-text'],
      },
      'notice-text': {
        id: 'notice-text',
        type: 'Text',
        props: { text: NOTICES[options.reason] },
      },
      facts: { id: 'facts', type: 'KeyValueList', props: { title: 'Case facts', items: facts } },
    },
  };

  const result = catalog.validateSurface(draft);
  if (!result.ok) {
    throw new Error(`Fallback template is invalid: ${JSON.stringify(result.issues)}`);
  }
  return result.value;
}
