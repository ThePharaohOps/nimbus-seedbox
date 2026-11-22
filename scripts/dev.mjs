#!/usr/bin/env node
// Lance l'API et l'interface en parallèle pour le développement, avec des sorties préfixées.
import { spawn } from 'node:child_process';

const tasks = [
  { name: 'api', color: '\x1b[35m', args: ['run', 'dev', '-w', 'server'] },
  { name: 'web', color: '\x1b[36m', args: ['run', 'dev', '-w', 'web'] },
];

const children = tasks.map(({ name, color, args }) => {
  const child = spawn('npm', args, { stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, FORCE_COLOR: '1' } });
  const prefix = `${color}${name.padEnd(4)}\x1b[0m│ `;
  const forward = (stream, target) => {
    let buffer = '';
    stream.on('data', (chunk) => {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) target.write(`${prefix}${line}\n`);
    });
  };
  forward(child.stdout, process.stdout);
  forward(child.stderr, process.stderr);
  child.on('exit', (code) => {
    console.log(`${prefix}terminé (code ${code})`);
    shutdown(code ?? 0);
  });
  return child;
});

let stopping = false;
function shutdown(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) child.kill('SIGTERM');
  setTimeout(() => process.exit(code), 500);
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
