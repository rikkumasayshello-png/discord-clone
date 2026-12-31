import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm'],
  platform: 'node',
  target: 'node20',
  outDir: 'dist',
  clean: true,
  sourcemap: true,
  // The shared workspace package points at TypeScript source, which plain Node
  // cannot run. Bundle it into the API output so `node dist/index.js` works.
  noExternal: ['@discord-clone/shared'],
});
