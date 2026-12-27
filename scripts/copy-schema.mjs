import { copyFileSync, mkdirSync } from 'node:fs';
import { build } from 'esbuild';

mkdirSync('dist/src', { recursive: true });
mkdirSync('dist/public', { recursive: true });
copyFileSync('src/schema.sql', 'dist/src/schema.sql');
await build({
  entryPoints: ['src/globe.ts'],
  outfile: 'dist/public/globe.js',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
});
