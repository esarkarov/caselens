import { z } from 'zod';

/** The browser checks the fields (`required`, `type="email"`), and the server decides. */
export const Credentials = z.strictObject({ email: z.string(), password: z.string() });
export type Credentials = z.infer<typeof Credentials>;
