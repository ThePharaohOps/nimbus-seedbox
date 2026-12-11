import { describe, expect, it } from 'vitest';
import { PeriodicTask } from '../src/lib/periodic.ts';
import { silentLog } from './helpers/app.ts';

const HOUR = 3_600_000;

/** Tâche dont chaque passage attend que le test le libère. */
function gatedTask() {
  const passes: (() => void)[] = [];
  const task = new PeriodicTask('test', HOUR, () => new Promise<void>((resolve) => passes.push(resolve)));
  return { task, passes };
}

describe('tâche périodique', () => {
  it('ne fait rien avant le démarrage ni après l’arrêt', async () => {
    let count = 0;
    const task = new PeriodicTask('test', HOUR, async () => void count++);
    await task.run();
    task.start(silentLog);
    await task.run();
    task.stop();
    await task.run();
    expect(count).toBe(1);
  });

  it('regroupe les demandes reçues pendant un passage en un seul passage suivant', async () => {
    const { task, passes } = gatedTask();
    task.start(silentLog);
    const first = task.run();
    const second = task.run();
    const third = task.run();
    expect(second).toBe(third);
    expect(passes).toHaveLength(1);

    let secondDone = false;
    void second.then(() => (secondDone = true));
    passes[0]!();
    await first;
    await Promise.resolve();
    expect(passes).toHaveLength(2); // le passage suivant a commencé…
    expect(secondDone).toBe(false); // … et la demande attend sa fin
    passes[1]!();
    await second;
    expect(passes).toHaveLength(2);
    task.stop();
  });

  it('consigne un passage en échec sans rejeter la promesse', async () => {
    const warnings: string[] = [];
    const log = {
      info() {},
      error() {},
      debug() {},
      warn: (_obj: unknown, message: string) => warnings.push(message),
    } as never;
    const task = new PeriodicTask('Essai', HOUR, async () => {
      throw new Error('boom');
    });
    task.start(log);
    await expect(task.run()).resolves.toBeUndefined();
    expect(warnings).toEqual(['Essai : passage en échec']);
    task.stop();
  });
});
