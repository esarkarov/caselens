export const PACKAGE_NAME = '@caselens/catalog';

export * from './catalog';
export { componentKey, defineComponent, eventRoute } from './define';
export type { ChildPolicy, ComponentDef } from './define';
export { buildFallbackSurface } from './fallback';
export type { FallbackOptions } from './fallback';
export { checkGraph, getElement } from './graph';
export type { GraphIssue, GraphIssueCode, GraphOptions } from './graph';
export { PatchError, RevMismatchError, applyPatch, readPointer, setPointer } from './reducer';
export { ColumnKind, DisplayValue, Gap, Tone } from './tokens';
export { defineCatalog, toModelJsonSchema } from './validate';
export type {
  Catalog,
  ModelComponentDescription,
  ValidationIssue,
  ValidationResult,
} from './validate';
