/** A decision that is on its way while no dialog says so. */
export interface InProgress {
  readonly kind: 'action' | 'rejection';
  /** The server's text for the action it is about. */
  readonly summary: string | null;
}
