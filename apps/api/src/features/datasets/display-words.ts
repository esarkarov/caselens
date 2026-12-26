import type { JsonObject } from '@caselens/contracts';

interface CodedColumn {
  readonly key: string;
  readonly words: ReadonlyMap<string, string>;
}

/** The columns that hold a code of the carrier or the shop, by the lookup that stored them. */
const CODED_COLUMNS: ReadonlyMap<string, CodedColumn> = new Map([
  [
    'getShipmentEvents',
    {
      key: 'status',
      words: new Map([
        ['label_created', 'Label created'],
        ['picked_up', 'Picked up'],
        ['arrived_at_hub', 'Arrived at hub'],
        ['delayed', 'Delayed'],
        ['out_for_delivery', 'Out for delivery'],
        ['delivered', 'Delivered'],
      ]),
    },
  ],
  ['getCustomerHistory', { key: 'kind', words: new Map([['order', 'Order']]) }],
]);

const humanize = (code: string): string => {
  const spaced = code.replaceAll('_', ' ');
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
};

/**
 * A row as a person reads it. Only what is served changes: the stored row and the agent's preview
 * keep the code, because code compares it, so views stored earlier show the words too.
 */
export function inWords(toolName: string, row: JsonObject): JsonObject {
  const column = CODED_COLUMNS.get(toolName);
  const code = column && row[column.key];
  if (column === undefined || typeof code !== 'string') return row;
  return { ...row, [column.key]: column.words.get(code) ?? humanize(code) };
}
