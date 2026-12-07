import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Arranca los dos servidores a la vez, sin dependencias: la aplicación y el
 * proveedor simulado, cada uno en su puerto. Ctrl+C para los dos.
 */
const rootDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

const services = [
  { name: 'app     ', script: 'server.js', color: '\u001b[36m' },
  { name: 'provider', script: 'provider-server.js', color: '\u001b[35m' }
];

const RESET = '\u001b[0m';
const children = [];

services.forEach(({ name, script, color }) => {
  const child = spawn(process.execPath, [path.join(rootDir, script)], {
    cwd: rootDir,
    env: process.env,
    stdio: ['ignore', 'pipe', 'pipe']
  });

  const prefix = (line) => `${color}${name}${RESET} │ ${line}`;
  const pipe = (stream) => {
    stream.setEncoding('utf8');
    let rest = '';
    stream.on('data', (chunk) => {
      const lines = (rest + chunk).split('\n');
      rest = lines.pop();
      lines.forEach((line) => console.log(prefix(line)));
    });
  };

  pipe(child.stdout);
  pipe(child.stderr);

  child.on('exit', (code) => {
    console.log(prefix(`exited with code ${code}`));
    children.filter((other) => other !== child).forEach((other) => other.kill('SIGTERM'));
    process.exit(code || 0);
  });

  children.push(child);
});

const stop = () => {
  children.forEach((child) => child.kill('SIGTERM'));
  process.exit(0);
};

process.on('SIGINT', stop);
process.on('SIGTERM', stop);
