import type { UsageResponse, UsageRow } from '@caselens/contracts';
import { Fragment } from 'react';

import { ScrollRegion } from '@/shared/ui/scroll-region';
import { TABLE, TABLE_CELL, TABLE_HEAD_ROW, TABLE_ROW } from '@/shared/ui/table';
import { formatUtcDate } from '@/shared/utils/utc-time';

import { rowCost, summaryCost, usageByDay, type SummaryCost } from '../utils/usage-cost';

export const LABEL = 'Usage per person and UTC day';
/** These classes give the rows and the summary their size; the skeleton uses the same ones. */
export const NUMBER = `${TABLE_CELL} text-right whitespace-nowrap`;
export const METRICS = 'grid grid-cols-2 gap-x-8 gap-y-4 min-[760px]:grid-cols-4';
export const METRIC = 'flex flex-col border-t-[1.5px] border-field pt-2';
export const USAGE_LIST = 'flex flex-col border-t-2 border-ink text-body';
export const USAGE_ITEM = 'flex flex-col gap-1 border-b border-line py-3';

type Sums = UsageResponse['totals'];

export const count = (value: number) => value.toLocaleString('en');

export const SUMS: readonly {
  readonly label: string;
  readonly words: (sums: Sums) => string;
  /** The longer words of the summary, where they differ. */
  readonly summary?: (sums: Sums) => SummaryCost;
}[] = [
  { label: 'Runs', words: ({ runs }) => count(runs) },
  { label: 'Input tokens', words: ({ inputTokens }) => count(inputTokens) },
  { label: 'Output tokens', words: ({ outputTokens }) => count(outputTokens) },
  { label: 'Estimated cost', words: rowCost, summary: summaryCost },
];

const Numbers = ({ sums }: Readonly<{ sums: Sums }>) =>
  SUMS.map(({ label, words }) => (
    <td key={label} className={NUMBER}>
      {words(sums)}
    </td>
  ));

const rowsByDay = (rows: readonly UsageRow[]) =>
  usageByDay(rows).map((sums) => ({ sums, rows: rows.filter(({ day }) => day === sums.day) }));

export interface UsageRowsProps {
  readonly usage: UsageResponse;
}

/** A row for each person and day, a day total where a day has several people, and the total. */
export const UsageTable = ({ usage }: UsageRowsProps) => (
  <ScrollRegion label={LABEL}>
    <table className={TABLE}>
      <caption className="sr-only">{LABEL}</caption>
      <thead>
        <tr className={TABLE_HEAD_ROW}>
          <th scope="col" className={TABLE_CELL}>
            Day (UTC)
          </th>
          <th scope="col" className={TABLE_CELL}>
            Person
          </th>
          {SUMS.map(({ label }) => (
            <th key={label} scope="col" className={NUMBER}>
              {label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rowsByDay(usage.rows).map(({ sums, rows }) => (
          <Fragment key={sums.day}>
            {rows.map((row) => (
              <tr key={row.userId} className={TABLE_ROW}>
                <th scope="row" className={`${TABLE_CELL} font-normal whitespace-nowrap`}>
                  <time dateTime={row.day}>{formatUtcDate(row.day)}</time>
                </th>
                <td className={TABLE_CELL}>{row.name}</td>
                <Numbers sums={row} />
              </tr>
            ))}
            {rows.length === 1 ? null : (
              <tr className={`${TABLE_ROW} bg-pane`}>
                <th scope="row" className={`${TABLE_CELL} font-normal whitespace-nowrap`}>
                  <time dateTime={sums.day}>{formatUtcDate(sums.day)}</time>
                </th>
                <td className={`${TABLE_CELL} font-semibold`}>Day total</td>
                <Numbers sums={sums} />
              </tr>
            )}
          </Fragment>
        ))}
      </tbody>
      <tfoot>
        <tr className="font-semibold">
          <th scope="row" colSpan={2} className={TABLE_CELL}>
            Total
          </th>
          <Numbers sums={usage.totals} />
        </tr>
      </tfoot>
    </table>
  </ScrollRegion>
);

const NumberList = ({ sums }: Readonly<{ sums: Sums }>) => (
  <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4">
    {SUMS.map(({ label, words }) => (
      <Fragment key={label}>
        <dt className="text-ink2">{label}</dt>
        <dd className="text-right">{words(sums)}</dd>
      </Fragment>
    ))}
  </dl>
);

/** The same rows for a narrow page. The total stands in the summary above. */
export const UsageList = ({ usage }: UsageRowsProps) => (
  <ul aria-label={LABEL} className={USAGE_LIST}>
    {rowsByDay(usage.rows).map(({ sums, rows }) => (
      <Fragment key={sums.day}>
        {[
          ...rows,
          ...(rows.length === 1 ? [] : [{ ...sums, userId: 'day', name: 'Day total' }]),
        ].map((row) => (
          <li key={row.userId} className={USAGE_ITEM}>
            <span className="font-semibold wrap-anywhere">{row.name}</span>
            <time dateTime={row.day} className="text-label text-ink2">
              {formatUtcDate(row.day)}
            </time>
            <NumberList sums={row} />
          </li>
        ))}
      </Fragment>
    ))}
  </ul>
);
