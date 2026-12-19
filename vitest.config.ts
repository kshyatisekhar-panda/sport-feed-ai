import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

const src = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@sports-ai/shared': src('./packages/shared/src/index.ts'),
      '@sports-ai/prompts': src('./packages/prompts/src/index.ts'),
    },
  },
  test: {
    include: ['apps/api/test/**/*.test.ts', 'packages/*/test/**/*.test.ts', 'eval/**/*.test.ts'],
  },
});
