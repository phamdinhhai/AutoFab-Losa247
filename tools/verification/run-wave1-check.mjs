// Service-free Wave1 checks. Use Node24 and point LOSA_PNPM_ENTRY at pnpm10 bin/pnpm.cjs.
import { spawn, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const [mode, ...files] = process.argv.slice(2);
const packageRoots = {
  helpers: 'libraries/helpers', providers: 'libraries/providers',
  libraries: 'libraries/nestjs-libraries', backend: 'apps/backend',
  frontend: 'apps/frontend', commands: 'apps/commands', sdk: 'apps/sdk', extension: 'apps/extension',
};
const commands = {
  'build-frontend': ['--filter', './apps/frontend', 'run', 'build'],
  'build-backend': ['--filter', './apps/backend', 'run', 'build'],
  'build-extension': ['--filter', './apps/extension', 'exec', 'vite', 'build'],
  lint: ['exec', 'eslint', '.', '--report-unused-disable-directives'],
  'prisma-generate': ['run', 'prisma-generate'],
  'descriptor-check': ['exec', 'node', 'tools/codegen/generate-studio-descriptor-registry.mjs', '--check'],
};
for (const [key, packageRoot] of Object.entries(packageRoots)) {
  commands[`unit-${key}`] = ['exec', 'vitest', 'run', '--root', packageRoot, ...files];
}
const args = commands[mode];
const entry = process.env.LOSA_PNPM_ENTRY;
if (!args || !entry || !fs.existsSync(entry)) throw new Error('Supply a known check and LOSA_PNPM_ENTRY for pnpm10.');
if (Number(process.versions.node.split('.')[0]) !== 24) throw new Error('Node24 required');
const pnpmVersion = execFileSync(process.execPath, [entry, '--version'], { encoding: 'utf8' }).trim();
if (pnpmVersion !== '10.34.4') throw new Error('Declared pnpm10.34.4 required');
const git = (...gitArgs) => execFileSync('git', gitArgs, { cwd: root, encoding: 'utf8' }).trim();
const out = path.join(root, 'docs/wave-1/evidence');
fs.mkdirSync(out, { recursive: true });
const start = new Date();
const label = `${mode}-${start.toISOString().replace(/[:.]/g, '-')}`;
const logPath = path.join(out, `${label}.log`);
const log = fs.createWriteStream(logPath, { encoding: 'utf8' });
const beforeHead = git('rev-parse', 'HEAD');
const sourceHashes = () => Object.fromEntries(
  [...new Set([
    ...git('diff', '--name-only', 'HEAD').split('\n'),
    ...git('ls-files', '--others', '--exclude-standard').split('\n'),
  ])].filter((file) => file && !file.startsWith('docs/') && fs.existsSync(path.join(root, file)))
    .sort().map((file) => [file, createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex')]),
);
const sourceAtStart = sourceHashes();
const env = {
  ...process.env,
  PUPPETEER_SKIP_DOWNLOAD: 'true',
  PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '1',
  NEXT_TELEMETRY_DISABLED: '1',
  ...(mode === 'build-frontend' && !process.env.NEXT_PUBLIC_BACKEND_URL
    ? { NEXT_PUBLIC_BACKEND_URL: 'http://localhost:4007/api' }
    : {}),
};
console.log(`Running ${mode}; Node${process.versions.node}/pnpm${pnpmVersion}; log ${path.relative(root, logPath)}`);
const child = spawn(process.execPath, [entry, ...args], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
child.stdout.on('data', (chunk) => log.write(chunk));
child.stderr.on('data', (chunk) => log.write(chunk));
child.on('error', (error) => log.write(`Spawn error: ${error.code || error.name}\n`));
child.on('close', (exitCode, signal) => {
  log.end(() => {
    const evidence = {
      mode, node: process.versions.node, pnpm: pnpmVersion,
      command: ['node', '<pnpm-entry>', ...args], startedAtUtc: start.toISOString(),
      endedAtUtc: new Date().toISOString(), headAtStart: beforeHead,
      headAtEnd: git('rev-parse', 'HEAD'), exitCode, signal,
      changedSourceHashesAtStart: sourceAtStart, changedSourceHashesAtEnd: sourceHashes(),
      workingTreeAtEnd: git('status', '--short'), result: exitCode === 0 ? 'PASS' : 'FAIL',
      log: path.relative(root, logPath).replaceAll('\\', '/'),
      scope: 'Build/unit/static check only; no app server, database apply or external business operation.',
    };
    fs.writeFileSync(path.join(out, `${label}.json`), `${JSON.stringify(evidence, null, 2)}\n`);
    console.log(`${mode}: ${evidence.result} (exit ${exitCode})`);
    process.exitCode = exitCode ?? 1;
  });
});
