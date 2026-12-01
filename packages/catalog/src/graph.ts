import { LIMITS, type Element, type Surface } from '@caselens/contracts';

export type GraphIssueCode =
  | 'too_many_elements'
  | 'id_mismatch'
  | 'missing_root'
  | 'missing_child'
  | 'cycle'
  | 'too_deep'
  | 'multiple_parents'
  | 'orphan';

export interface GraphIssue {
  readonly code: GraphIssueCode;
  readonly id?: string;
}

export interface GraphOptions {
  readonly allowMissingChildren?: boolean;
}

type ElementMap = Readonly<Record<string, Element>>;

export const getElement = (surface: Pick<Surface, 'elements'>, id: string): Element | undefined =>
  Object.hasOwn(surface.elements, id) ? (surface.elements as ElementMap)[id] : undefined;

export function checkGraph(
  surface: Pick<Surface, 'elements' | 'root'>,
  options: GraphOptions = {},
): GraphIssue[] {
  const ids = Object.keys(surface.elements);
  if (ids.length > LIMITS.maxElements) return [{ code: 'too_many_elements' }];

  const issues: GraphIssue[] = [];
  for (const id of ids) {
    if (getElement(surface, id)?.id !== id) issues.push({ code: 'id_mismatch', id });
  }
  if (!getElement(surface, surface.root)) {
    return [...issues, { code: 'missing_root', id: surface.root }];
  }

  const seen = new Set<string>();
  const onPath = new Set<string>();

  const walk = (id: string, depth: number): void => {
    if (depth > LIMITS.maxDepth) {
      issues.push({ code: 'too_deep', id });
      return;
    }
    if (onPath.has(id)) {
      issues.push({ code: 'cycle', id });
      return;
    }
    if (seen.has(id)) {
      issues.push({ code: 'multiple_parents', id });
      return;
    }
    seen.add(id);
    onPath.add(id);
    for (const childId of getElement(surface, id)?.children ?? []) {
      if (!getElement(surface, childId)) {
        if (options.allowMissingChildren !== true) {
          issues.push({ code: 'missing_child', id: childId });
        }
        continue;
      }
      walk(childId, depth + 1);
    }
    onPath.delete(id);
  };

  walk(surface.root, 0);
  for (const id of ids) {
    if (!seen.has(id) && !issues.some((issue) => issue.id === id)) {
      issues.push({ code: 'orphan', id });
    }
  }
  return issues;
}
