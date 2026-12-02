export const PACKAGE_NAME = '@caselens/renderer';

export { PatchError, RevMismatchError } from '@caselens/catalog';
export { catalogRegistry } from './catalog-registry';
export type { RendererHost, UnsupportedReason, UnsupportedReport } from './context';
export { formatMoney } from './format';
export { createRegistry, register } from './registry';
export type { NodeProps, PropsOf, Registry, RegistryEntry } from './registry';
export { safeHref } from './safe-href';
export { createSessionSequencer } from './sequencer';
export type {
  EventSourceLike,
  SequencerProblem,
  SessionSequencer,
  SessionState,
} from './sequencer';
export { SurfaceValidationError, createSurfaceStore } from './store';
export type { SurfaceStore } from './store';
export { SurfaceRenderer } from './surface-renderer';
export type { SurfaceRendererProps } from './surface-renderer';
