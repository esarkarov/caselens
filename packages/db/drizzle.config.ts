import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: ['./src/auth-schema.ts', './src/product-schema.ts'],
  out: './migrations',
  strict: true,
  verbose: true,
});
