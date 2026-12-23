// Build step for the Freebuff Sites Publish button. The button runs `npm run build`
// in the repository root, but the Worker project and its dependencies live in site/.
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';

const siteDir = dirname(fileURLToPath(import.meta.url));
const isWindows = process.platform === 'win32';

function run(command, args, shell = false) {
  const result = spawnSync(command, args, { cwd: siteDir, stdio: 'inherit', shell });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

// A fresh workspace may have no site/node_modules yet. Install from the lockfile.
if (!existsSync(new URL('./node_modules/esbuild', import.meta.url))) {
  run('npm', ['ci', '--no-audit', '--no-fund'], isWindows);
}

run(process.execPath, ['build.mjs']);
