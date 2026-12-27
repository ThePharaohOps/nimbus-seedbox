import { type ChildProcessByStdio, spawn } from 'node:child_process';
import os from 'node:os';
import type { Readable } from 'node:stream';

/**
 * Lancement d'outils externes (FFmpeg, 7-Zip) sur des fichiers venus de torrents, donc non
 * fiables : arguments passés sans shell, priorité basse, et environnement minimal, sans
 * les secrets du panneau (APP_SECRET, mots de passe).
 */
export type ToolProcess = ChildProcessByStdio<null, Readable, Readable>;

export function spawnTool(command: string, args: string[]): ToolProcess {
  const child = spawn(command, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { PATH: process.env.PATH ?? '', LANG: 'C.UTF-8', HOME: os.tmpdir() },
  });
  try {
    if (child.pid) os.setPriority(child.pid, 10);
  } catch {
    /* processus déjà terminé */
  }
  return child;
}

export class ToolError extends Error {
  /** Code de sortie (null : outil absent, interrompu ou trop lent). */
  readonly exitCode: number | null;

  constructor(message: string, exitCode: number | null) {
    super(message);
    this.name = 'ToolError';
    this.exitCode = exitCode;
  }
}

const MAX_OUTPUT = 32 * 1024 * 1024;
const MAX_ERRORS = 4096;

/** Exécute un outil jusqu'au bout et renvoie sa sortie ; `onOutput` la suit au fil de l'eau. */
export async function runTool(
  command: string,
  args: string[],
  options: { timeoutMs?: number; signal?: AbortSignal; onOutput?: (chunk: string) => void } = {},
): Promise<string> {
  const child = spawnTool(command, args);
  let output = '';
  let errors = '';
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
    if (options.onOutput) options.onOutput(chunk);
    else if (output.length < MAX_OUTPUT) output += chunk;
  });
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
    errors = (errors + chunk).slice(-MAX_ERRORS);
  });
  const kill = () => child.kill('SIGKILL');
  const timer = options.timeoutMs ? setTimeout(kill, options.timeoutMs) : null;
  options.signal?.addEventListener('abort', kill, { once: true });
  try {
    const code = await new Promise<number | null>((resolve, reject) => {
      child.on('error', reject);
      child.on('close', resolve);
    }).catch((error: Error) => {
      throw new ToolError(error.message, null);
    });
    if (code !== 0) throw new ToolError(errors.trim() || `${command} : code ${code}`, code);
    return output;
  } finally {
    if (timer) clearTimeout(timer);
    options.signal?.removeEventListener('abort', kill);
  }
}

/** L'outil est-il installé ? */
export function toolAvailable(command: string, args: string[]): Promise<boolean> {
  return runTool(command, args, { timeoutMs: 10_000 }).then(
    () => true,
    () => false,
  );
}
