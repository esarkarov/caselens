import { z } from 'zod';

import { Organization } from './organizations';
import { Principal } from './roles';

export const HealthResponse = z.object({ status: z.literal('ok') });
export type HealthResponse = z.infer<typeof HealthResponse>;

export const ReadyResponse = z.object({ status: z.literal('ready') });
export type ReadyResponse = z.infer<typeof ReadyResponse>;

export const MeResponse = z.object({
  principal: Principal,
  organization: Organization,
});
export type MeResponse = z.infer<typeof MeResponse>;
