import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance, LightMyRequestResponse } from 'fastify';
import { buildApp } from '../../src/app.ts';
import { bootstrap } from '../../src/bootstrap.ts';
import { loadConfig } from '../../src/config.ts';
import { createContext, type AppContext } from '../../src/context.ts';
import { openDatabase } from '../../src/db.ts';
import { hashPassword } from '../../src/lib/password.ts';
import type { Role } from '../../src/services/users.ts';

/** Application complète (base en mémoire, dossiers temporaires) pour les tests d'API. */

export const ORIGIN = 'https://seedbox.test';
export const PASSWORD = 'Tests-Nimbus-Passw0rd';

export const silentLog = { info() {}, warn() {}, error() {}, debug() {} } as never;

export interface TestApp {
  app: FastifyInstance;
  ctx: AppContext;
  tmp: string;
  close(): Promise<void>;
}

/** `prepare` ajuste le contexte avant le montage des routes (services de test…). */
export async function createTestApp(
  env: Record<string, string> = {},
  prepare?: (ctx: AppContext) => void,
): Promise<TestApp> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-test-'));
  const config = loadConfig({
    NODE_ENV: 'test',
    PUBLIC_URL: ORIGIN,
    APP_SECRET: 'test-secret-'.padEnd(48, 'x'),
    QBT_PASSWORD: 'unused',
    QBT_URL: 'http://127.0.0.1:9',
    DATA_DIR: path.join(tmp, 'data'),
    DOWNLOADS_DIR: path.join(tmp, 'downloads'),
    INITIAL_ADMIN_USERNAME: 'admin',
    INITIAL_ADMIN_PASSWORD: 'Initial-Root-Passw0rd',
    ...env,
  });
  const ctx = createContext(config, openDatabase(':memory:'));
  prepare?.(ctx);
  const app = await buildApp(ctx);
  await bootstrap(ctx, silentLog);
  return {
    app,
    ctx,
    tmp,
    async close() {
      await app.close();
      fs.rmSync(tmp, { recursive: true, force: true });
    },
  };
}

export const json = (res: LightMyRequestResponse) => res.json() as Record<string, any>;

export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/** Client de l'interface : conserve le cookie de session et envoie les en-têtes anti-CSRF. */
export function sessionClient(t: TestApp) {
  let cookie = '';
  return async (method: Method, url: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await t.app.inject({
      method,
      url,
      payload: body as never,
      headers: {
        ...(cookie ? { cookie } : {}),
        ...(method === 'GET' ? {} : { origin: ORIGIN, 'x-nimbus-request': '1', 'sec-fetch-site': 'same-origin' }),
        ...headers,
      },
    });
    const set = res.cookies.find((c) => c.name === t.ctx.config.cookieName);
    if (set) cookie = set.value ? `${set.name}=${set.value}` : '';
    return res;
  };
}

export type SessionClient = ReturnType<typeof sessionClient>;

/** Crée un compte prêt à l'emploi (mot de passe {@link PASSWORD}) et le connecte. */
export async function createUser(
  t: TestApp,
  username: string,
  options: { role?: Role; quotaBytes?: number | null } = {},
): Promise<{ id: number; call: SessionClient }> {
  const row = t.ctx.users.create({
    username,
    passwordHash: await hashPassword(PASSWORD),
    role: options.role ?? 'user',
    quotaBytes: options.quotaBytes ?? null,
    mustChangePassword: false,
  });
  const call = sessionClient(t);
  const res = await call('POST', '/api/auth/login', { username, password: PASSWORD });
  if (res.statusCode !== 200) throw new Error(`Connexion de ${username} impossible : ${res.body}`);
  return { id: row.id, call };
}
