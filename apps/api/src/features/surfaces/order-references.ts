import { Timeline, WeekdayCount } from '@caselens/catalog';
import type { JsonObject, Surface, SurfaceIssue } from '@caselens/contracts';

interface OrderReference {
  readonly path: string;
  readonly orderDatasetId: string;
  readonly questioned: readonly string[];
}

/** The references of a view that the catalogue has already accepted. */
function orderReferences(surface: Surface): OrderReference[] {
  return Object.values(surface.elements).flatMap((element) => {
    const path = `/elements/${element.id}/props`;
    if (element.type === WeekdayCount.type) {
      const { orderDatasetId, questionedDates = [] } = WeekdayCount.props.parse(element.props);
      return [{ path, orderDatasetId, questioned: questionedDates.map(({ date }) => date) }];
    }
    if (element.type === Timeline.type) {
      const { orderDatasetId } = Timeline.props.parse(element.props);
      return orderDatasetId === undefined ? [] : [{ path, orderDatasetId, questioned: [] }];
    }
    return [];
  });
}

function weekdaysOf(order: JsonObject): string[] {
  const listed = order.weekdaysAfterPromise;
  return Array.isArray(listed) ? listed.filter((day) => typeof day === 'string') : [];
}

function questionedIssue(date: string, weekdays: readonly string[]): string {
  const [first, last] = [weekdays[0], weekdays.at(-1)];
  return first === undefined || last === undefined
    ? 'The order has no list of weekdays after its promise, so no date can be questioned. Leave out questionedDates.'
    : `${date} is not one of the weekdays that are counted. Question only a day from Monday to Friday between ${first} and ${last}, or leave it out.`;
}

/**
 * What the catalogue cannot check, because it needs the stored order: a reference leads to the order
 * of this case, and a questioned date is one of the weekdays that the server counted.
 */
export async function checkOrderReferences(
  surface: Surface,
  findOrder: (datasetId: string) => Promise<JsonObject | null>,
): Promise<SurfaceIssue[]> {
  const issues: SurfaceIssue[] = [];
  const orders = new Map<string, JsonObject | null>();
  for (const { path, orderDatasetId, questioned } of orderReferences(surface)) {
    let order = orders.get(orderDatasetId);
    if (order === undefined) {
      order = await findOrder(orderDatasetId);
      orders.set(orderDatasetId, order);
    }
    if (order === null) {
      issues.push({
        path: `${path}/orderDatasetId`,
        code: 'not_the_order',
        message:
          'This is not the order of this case. Use the datasetId that getOrder returned; if it found no order, leave out the reference and any WeekdayCount.',
      });
      continue;
    }
    const weekdays = weekdaysOf(order);
    questioned.forEach((date, index) => {
      if (weekdays.includes(date)) return;
      issues.push({
        path: `${path}/questionedDates/${String(index)}/date`,
        code: 'not_a_counted_weekday',
        message: questionedIssue(date, weekdays),
      });
    });
  }
  return issues;
}
