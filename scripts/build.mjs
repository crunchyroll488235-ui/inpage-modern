import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
rmSync('dist', { recursive: true, force: true });
const common = { bundle: true, logLevel: 'warning', sourcemap: false, legalComments: 'none' };
await Promise.all([
  build({ ...common, entryPoints: ['src/main/main.ts'], outfile: 'dist/main/main.cjs', platform: 'node', format: 'cjs', external: ['electron'], target: 'node22' }),
  build({ ...common, entryPoints: { preload: 'src/preload/preload.ts', print: 'src/preload/print.ts', poetry: 'src/preload/poetry.ts' }, outdir: 'dist/preload', outExtension: { '.js': '.cjs' }, platform: 'node', format: 'cjs', external: ['electron'] }),
  build({ ...common, entryPoints: { app: 'src/renderer/main.tsx', print: 'src/renderer/print.ts', poetry: 'src/renderer/poetry/main.tsx' }, outdir: 'dist/renderer', platform: 'browser', format: 'iife', jsx: 'automatic', minify: true, define: { 'process.env.NODE_ENV': '"production"' } }),
]);
mkdirSync('dist/renderer/fonts', { recursive: true });
for (const f of ['index.html', 'print.html', 'poetry.html', 'app.css', 'doc.css', 'poetry.css']) cpSync(`src/renderer/${f}`, `dist/renderer/${f}`);
cpSync('src/renderer/assets/fonts', 'dist/renderer/fonts', { recursive: true });
cpSync('assets', 'dist/assets', { recursive: true });
cpSync('content/poetry', 'dist/assets/poetry', { recursive: true });
