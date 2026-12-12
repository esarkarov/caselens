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

export interface FallbackOptions {
  readonly surfaceId: string;
  readonly rev?: number;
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
        props: {
          text: 'The assistant could not build a tailored view for this case. The case facts are below. You can ask the assistant again with a new message, or continue manually.',
        },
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
