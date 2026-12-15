import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const api = resolve(root, 'simss-clinic-api');
const nextArgs = process.argv.slice(2);
const services = [
  {
    name: 'Clinic API',
    cwd: api,
    args: [
      resolve(api, 'node_modules', 'tsx', 'dist', 'cli.mjs'),
      'watch',
      'src/server.ts',
    ],
  },
  {
    name: 'Next.js',
    cwd: root,
    args: [
      resolve(root, 'node_modules', 'next', 'dist', 'bin', 'next'),
      'dev',
      ...nextArgs,
    ],
  },
];

const children = services.map(({ cwd, args }) =>
  spawn(process.execPath, args, { cwd, stdio: 'inherit', env: process.env }),
);
let stopping = false;

function stopChildren(signal = 'SIGTERM') {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (child.exitCode === null && child.signalCode === null) child.kill(signal);
  }
}

for (let index = 0; index < children.length; index += 1) {
  const child = children[index];
  const service = services[index];

  child.on('error', (error) => {
    console.error(`Could not start ${service.name}.`, error);
    process.exitCode = 1;
    stopChildren();
  });

  child.on('exit', (code) => {
    if (stopping) return;
    process.exitCode = code ?? 1;
    stopChildren();
  });
}

process.on('SIGINT', () => {
  process.exitCode = 130;
  stopChildren();
});

process.on('SIGTERM', () => {
  process.exitCode = 143;
  stopChildren();
});
