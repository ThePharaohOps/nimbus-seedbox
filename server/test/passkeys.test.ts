import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { bootstrap } from '../src/bootstrap.ts';
import { loadConfig } from '../src/config.ts';
import { createContext, type AppContext } from '../src/context.ts';
import { openDatabase } from '../src/db.ts';
import { CborError, decodeCbor } from '../src/lib/cbor.ts';
import { WebAuthnError, verifyAuthentication, verifyRegistration } from '../src/lib/webauthn.ts';

const ORIGIN = 'https://seedbox.test';
const RP_ID = 'seedbox.test';
const b64 = (data: Uint8Array | Buffer) => Buffer.from(data).toString('base64url');
const sha256 = (data: Buffer | string) => crypto.createHash('sha256').update(data).digest();

// --- Encodeur CBOR minimal (côté « authentificateur » du test) ---------------------------
function cbor(value: unknown): Buffer {
  const head = (major: number, length: number) => {
    if (length < 24) return Buffer.from([(major << 5) | length]);
    if (length < 256) return Buffer.from([(major << 5) | 24, length]);
    const b = Buffer.alloc(3);
    b[0] = (major << 5) | 25;
    b.writeUInt16BE(length, 1);
    return b;
  };
  if (typeof value === 'number') return value >= 0 ? head(0, value) : head(1, -1 - value);
  if (typeof value === 'string') return Buffer.concat([head(3, Buffer.byteLength(value)), Buffer.from(value)]);
  if (value instanceof Uint8Array) return Buffer.concat([head(2, value.length), Buffer.from(value)]);
  if (value instanceof Map) {
    return Buffer.concat([head(5, value.size), ...[...value].flatMap(([k, v]) => [cbor(k), cbor(v)])]);
  }
  throw new Error('type non géré');
}

/** Authentificateur logiciel : une vraie paire de clés, des réponses signées comme un appareil. */
class SoftAuthenticator {
  readonly id = crypto.randomBytes(32);
  readonly kind: 'es256' | 'ed25519';
  readonly keys: { publicKey: crypto.KeyObject; privateKey: crypto.KeyObject };
  counter = 0;

  constructor(kind: 'es256' | 'ed25519' = 'es256') {
    this.kind = kind;
    this.keys =
      kind === 'es256'
        ? crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' })
        : crypto.generateKeyPairSync('ed25519');
  }

  #coseKey(): Buffer {
    const jwk = this.keys.publicKey.export({ format: 'jwk' });
    const x = Buffer.from(jwk.x!, 'base64url');
    if (this.kind === 'ed25519')
      return cbor(
        new Map<number, unknown>([
          [1, 1],
          [3, -8],
          [-1, 6],
          [-2, x],
        ]),
      );
    const y = Buffer.from(jwk.y!, 'base64url');
    return cbor(
      new Map<number, unknown>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, x],
        [-3, y],
      ]),
    );
  }

  #authData(flags: number, rpId: string, withCredential: boolean): Buffer {
    const count = Buffer.alloc(4);
    count.writeUInt32BE(this.counter);
    const parts: Uint8Array[] = [sha256(rpId), Buffer.from([flags]), count];
    if (withCredential) {
      const length = Buffer.alloc(2);
      length.writeUInt16BE(this.id.length);
      parts.push(Buffer.alloc(16), length, this.id, this.#coseKey());
    }
    return Buffer.concat(parts);
  }

  create(challenge: string, options: { origin?: string; rpId?: string; flags?: number } = {}) {
    const clientData = Buffer.from(
      JSON.stringify({ type: 'webauthn.create', challenge, origin: options.origin ?? ORIGIN }),
    );
    const authData = this.#authData(options.flags ?? 0x45, options.rpId ?? RP_ID, true);
    return {
      id: b64(this.id),
      rawId: b64(this.id),
      type: 'public-key',
      response: {
        clientDataJSON: b64(clientData),
        attestationObject: b64(
          cbor(
            new Map<string, unknown>([
              ['fmt', 'none'],
              ['attStmt', new Map()],
              ['authData', authData],
            ]),
          ),
        ),
        transports: ['internal'],
      },
    };
  }

  get(challenge: string, options: { origin?: string; flags?: number; userHandle?: string } = {}) {
    this.counter += 1;
    const clientData = Buffer.from(
      JSON.stringify({ type: 'webauthn.get', challenge, origin: options.origin ?? ORIGIN }),
    );
    const authData = this.#authData(options.flags ?? 0x05, RP_ID, false);
    const signed = Buffer.concat([authData, sha256(clientData)]);
    const signature =
      this.kind === 'es256'
        ? crypto.sign('sha256', signed, this.keys.privateKey)
        : crypto.sign(null, signed, this.keys.privateKey);
    return {
      id: b64(this.id),
      rawId: b64(this.id),
      type: 'public-key',
      response: {
        clientDataJSON: b64(clientData),
        authenticatorData: b64(authData),
        signature: b64(signature),
        userHandle: options.userHandle ?? null,
      },
    };
  }
}

const expected = (challenge: string) => ({ challenge, origin: ORIGIN, rpId: RP_ID });
const challenge = () => b64(crypto.randomBytes(32));

describe('CBOR', () => {
  it('décode une table et refuse les données invalides', () => {
    const decoded = decodeCbor(
      cbor(
        new Map<unknown, unknown>([
          ['a', 1],
          [-2, Buffer.from([1, 2])],
        ]),
      ),
    ).value as Map<unknown, unknown>;
    expect(decoded.get('a')).toBe(1);
    expect(decoded.get(-2)).toEqual(new Uint8Array([1, 2]));
    expect(() => decodeCbor(Buffer.from([0x5a, 0xff, 0xff, 0xff, 0xff]))).toThrow(CborError); // longueur > données
    expect(() => decodeCbor(Buffer.from([0x9f]))).toThrow(CborError); // longueur indéfinie
    expect(() => decodeCbor(Buffer.from([0xa2, 0x01, 0x00, 0x01, 0x00]))).toThrow(CborError); // clé en double
  });
});

describe('WebAuthn : vérifications', () => {
  for (const kind of ['es256', 'ed25519'] as const) {
    it(`enregistre puis vérifie une passkey ${kind}`, () => {
      const device = new SoftAuthenticator(kind);
      const c1 = challenge();
      const passkey = verifyRegistration(device.create(c1), expected(c1));
      expect(passkey).toMatchObject({ id: b64(device.id), alg: kind === 'es256' ? -7 : -8, backedUp: false });
      const c2 = challenge();
      const result = verifyAuthentication(device.get(c2), expected(c2), { ...passkey, signCount: 0 });
      expect(result.signCount).toBe(1);
    });
  }

  it('refuse une passkey créée pour un autre site, une autre adresse ou sans biométrie', () => {
    const device = new SoftAuthenticator();
    const c = challenge();
    expect(() => verifyRegistration(device.create(c, { origin: 'https://phishing.example' }), expected(c))).toThrow(
      'autre adresse',
    );
    expect(() => verifyRegistration(device.create(c, { rpId: 'phishing.example' }), expected(c))).toThrow('autre site');
    expect(() => verifyRegistration(device.create(c, { flags: 0x41 }), expected(c))).toThrow('biométrie');
    expect(() => verifyRegistration(device.create(c), expected(challenge()))).toThrow('expiré');
  });

  it('refuse une signature falsifiée et une passkey clonée', () => {
    const device = new SoftAuthenticator();
    const c1 = challenge();
    const passkey = verifyRegistration(device.create(c1), expected(c1));
    const intruder = new SoftAuthenticator();
    const c2 = challenge();
    // Même identifiant, autre clé : la signature ne correspond pas.
    const forged = { ...intruder.get(c2), id: b64(device.id), rawId: b64(device.id) };
    expect(() => verifyAuthentication(forged, expected(c2), { ...passkey, signCount: 0 })).toThrow(WebAuthnError);
    // Compteur qui ne progresse pas : copie probable.
    const c3 = challenge();
    expect(() => verifyAuthentication(device.get(c3), expected(c3), { ...passkey, signCount: 50 })).toThrow('copiée');
  });
});

describe('passkeys : parcours complet par l’API', () => {
  let tmp: string;
  let app: FastifyInstance;
  let ctx: AppContext;
  let cookie = '';

  const call = async (method: 'GET' | 'POST' | 'DELETE', url: string, body?: unknown, auth = true) => {
    const res = await app.inject({
      method,
      url,
      payload: body as never,
      headers: {
        ...(auth && cookie ? { cookie } : {}),
        ...(method === 'GET' ? {} : { origin: ORIGIN, 'x-nimbus-request': '1', 'sec-fetch-site': 'same-origin' }),
      },
    });
    const set = res.cookies.find((c) => c.name === ctx.config.cookieName);
    if (set && auth) cookie = set.value ? `${set.name}=${set.value}` : '';
    return { status: res.statusCode, data: res.json() as Record<string, any>, cookies: res.cookies };
  };

  beforeAll(async () => {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-passkeys-'));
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
    });
    ctx = createContext(config, openDatabase(':memory:'));
    app = await buildApp(ctx);
    await bootstrap(ctx, { info() {}, warn() {}, error() {}, debug() {} } as never);
    await call('POST', '/api/auth/login', { username: 'admin', password: 'Initial-Root-Passw0rd' });
    await call('POST', '/api/auth/password', {
      currentPassword: 'Initial-Root-Passw0rd',
      newPassword: 'Passkey-Chef-Passw0rd',
    });
    await call('POST', '/api/auth/login', { username: 'admin', password: 'Passkey-Chef-Passw0rd' });
  });

  afterAll(async () => {
    await app.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  const device = new SoftAuthenticator();

  it('exige le mot de passe pour créer une passkey', async () => {
    expect((await call('POST', '/api/auth/passkeys/options', { password: 'faux' })).status).toBe(400);
    const options = await call('POST', '/api/auth/passkeys/options', { password: 'Passkey-Chef-Passw0rd' });
    expect(options.status).toBe(200);
    expect(options.data).toMatchObject({
      rp: { id: RP_ID },
      user: { name: 'admin' },
      attestation: 'none',
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    });
    const created = await call('POST', '/api/auth/passkeys', {
      challenge: options.data.challenge,
      name: 'Mon téléphone',
      credential: device.create(options.data.challenge),
    });
    expect(created.status).toBe(200);
    expect(created.data.passkey).toMatchObject({ name: 'Mon téléphone', backedUp: false });
    // Le défi ne sert qu'une fois.
    const replay = await call('POST', '/api/auth/passkeys', {
      challenge: options.data.challenge,
      name: 'Rejeu',
      credential: device.create(options.data.challenge),
    });
    expect(replay.status).toBe(400);
    expect((await call('GET', '/api/auth/passkeys')).data.passkeys).toHaveLength(1);
  });

  it('connecte sans mot de passe ni code 2FA, avec un défi à usage unique', async () => {
    const options = await call('POST', '/api/auth/login/passkey/options', {}, false);
    expect(options.data).toMatchObject({ rpId: RP_ID, userVerification: 'required' });
    const handle = ctx.passkeys.userHandle(1);
    const credential = device.get(options.data.challenge, { userHandle: handle });
    const login = await call(
      'POST',
      '/api/auth/login/passkey',
      { challenge: options.data.challenge, credential },
      false,
    );
    expect(login.status).toBe(200);
    expect(login.data.user.username).toBe('admin');
    expect(login.cookies.some((c) => c.name === ctx.config.cookieName && c.value)).toBe(true);
    const again = await call(
      'POST',
      '/api/auth/login/passkey',
      { challenge: options.data.challenge, credential },
      false,
    );
    expect(again.status).toBe(400);
    expect(ctx.audit.list({ limit: 5 }).some((e) => e.action === 'auth.login' && e.details?.method === 'passkey')).toBe(
      true,
    );
  });

  it('refuse une passkey inconnue ou d’un compte désactivé', async () => {
    const stranger = new SoftAuthenticator();
    const o1 = await call('POST', '/api/auth/login/passkey/options', {}, false);
    const unknown = await call(
      'POST',
      '/api/auth/login/passkey',
      { challenge: o1.data.challenge, credential: stranger.get(o1.data.challenge) },
      false,
    );
    expect(unknown.status).toBe(401);
    ctx.users.update(1, { disabled: 1 });
    const o2 = await call('POST', '/api/auth/login/passkey/options', {}, false);
    const disabled = await call(
      'POST',
      '/api/auth/login/passkey',
      { challenge: o2.data.challenge, credential: device.get(o2.data.challenge) },
      false,
    );
    expect(disabled.status).toBe(403);
    ctx.users.update(1, { disabled: 0 });
  });

  it('supprime une passkey', async () => {
    const [passkey] = (await call('GET', '/api/auth/passkeys')).data.passkeys;
    expect((await call('DELETE', `/api/auth/passkeys/${passkey.id}`)).status).toBe(200);
    expect((await call('GET', '/api/auth/passkeys')).data.passkeys).toEqual([]);
    expect((await call('DELETE', `/api/auth/passkeys/${passkey.id}`)).status).toBe(404);
  });
});
