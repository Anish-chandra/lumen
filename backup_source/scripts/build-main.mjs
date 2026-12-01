import { build } from 'esbuild';
import { rmSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const shared = {
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  sourcemap: 'linked',
  // Everything in node_modules stays external: electron-builder ships production
  // dependencies, and native/wasm assets keep their normal on-disk layout.
  packages: 'external',
  logLevel: 'info',
  define: { 'process.env.NODE_ENV': JSON.stringify(process.env.NODE_ENV ?? 'production') },
};

export async function buildMain({ watch = false, onRebuild } = {}) {
  rmSync('dist/main', { recursive: true, force: true });
  rmSync('dist/preload', { recursive: true, force: true });
  await Promise.all([
    build({ ...shared, entryPoints: ['src/main/index.ts'], outfile: 'dist/main/index.cjs' }),
    build({ ...shared, entryPoints: ['src/preload/index.ts'], outfile: 'dist/preload/index.cjs' }),
  ]);
  if (watch) {
    const { context } = await import('esbuild');
    for (const [entry, out] of [
      ['src/main/index.ts', 'dist/main/index.cjs'],
      ['src/preload/index.ts', 'dist/preload/index.cjs'],
    ]) {
      const ctx = await context({ ...shared, entryPoints: [entry], outfile: out });
      await ctx.watch();
    }
    onRebuild?.();
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await buildMain();
}
