// Bundles the Worker and writes the manifest that Freebuff Sites deploys.
// The browser scripts are copied to .txt first, so they are bundled as text and
// not run inside the Worker.
import { build } from 'esbuild';
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

await mkdir('src/scripts', { recursive: true });
await copyFile('../assets/js/app.js', 'src/scripts/app.js.txt');
await copyFile('../assets/js/theme.js', 'src/scripts/theme.js.txt');
await copyFile('../assets/js/nav.js', 'src/scripts/nav.js.txt');
await copyFile('../assets/js/sw.js', 'src/scripts/sw.js.txt');

const outfile = 'dist/worker.js';

await build({
  entryPoints: ['src/index.js'],
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  outfile,
  // bcryptjs falls back to Node's crypto module; Workers use Web Crypto.
  alias: { crypto: fileURLToPath(new URL('./src/shim/crypto.js', import.meta.url)) },
  loader: {
    '.css': 'text',
    '.svg': 'text',
    '.txt': 'text',
  },
  logLevel: 'info',
});

const manifest = {
  entrypoint: 'worker.js',
  compatibilityDate: '2025-01-01',
  // Paths are resolved from the folder that holds this manifest.
  modules: [{ name: 'worker.js', type: 'esm', path: 'worker.js' }],
};

await writeFile('dist/manifest.json', JSON.stringify(manifest, null, 2) + '\n');
console.log('Wrote dist/manifest.json');
