import type { ActionRequest, Interaction } from '@caselens/contracts';

export type Pending = {
  /** The server's text for the action this is about, to name it in the result. */
  readonly summary: string | null;
} & (
  | { readonly route: 'action'; readonly body: ActionRequest; readonly offerKey: string }
  | {
      readonly route: 'agent';
      readonly interaction: Interaction;
      readonly offerKey: string | null;
    }
);
