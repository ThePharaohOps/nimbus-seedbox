import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decryptPayload } from './helpers/web-push.ts';
import { encryptPayload, generateVapidKeys, validSubscriptionKeys, vapidAuthorization } from '../src/lib/web-push.ts';

/** Vecteur de test de la RFC 8291 (annexe A). */
const RFC = {
  plaintext: 'When I grow up, I want to be a watermelon',
  asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  uaPrivate: 'q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94',
  uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  body: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN',
};

describe('chiffrement Web Push (RFC 8291)', () => {
  it('reproduit le vecteur de test de la RFC', () => {
    const serverKey = crypto.createECDH('prime256v1');
    serverKey.setPrivateKey(Buffer.from(RFC.asPrivate, 'base64url'));
    const body = encryptPayload(
      Buffer.from(RFC.plaintext),
      { p256dh: RFC.uaPublic, auth: RFC.auth },
      { salt: Buffer.from(RFC.salt, 'base64url'), serverKey },
    );
    expect(body.toString('base64url')).toBe(RFC.body);
  });

  it('produit un message que le navigateur abonné sait déchiffrer', () => {
    const browser = crypto.createECDH('prime256v1');
    browser.generateKeys();
    const keys = { p256dh: browser.getPublicKey('base64url'), auth: crypto.randomBytes(16).toString('base64url') };
    const message = Buffer.from(JSON.stringify({ title: 'Téléchargement terminé', body: 'Ma Série' }));

    const first = encryptPayload(message, keys);
    expect(decryptPayload(first, browser, keys.auth)).toEqual(message);
    // Sel et clé éphémère tirés à chaque envoi : deux envois ne se ressemblent pas.
    expect(encryptPayload(message, keys).equals(first)).toBe(false);
  });

  it('refuse un message trop long pour un enregistrement', () => {
    expect(() => encryptPayload(Buffer.alloc(4080), { p256dh: RFC.uaPublic, auth: RFC.auth })).toThrow(RangeError);
  });

  it('valide les clés d’abonnement', () => {
    expect(validSubscriptionKeys({ p256dh: RFC.uaPublic, auth: RFC.auth })).toBe(true);
    expect(validSubscriptionKeys({ p256dh: RFC.uaPublic, auth: 'court' })).toBe(false);
    const offCurve = Buffer.from(RFC.uaPublic, 'base64url');
    offCurve[64] = offCurve[64]! ^ 1;
    expect(validSubscriptionKeys({ p256dh: offCurve.toString('base64url'), auth: RFC.auth })).toBe(false);
    expect(validSubscriptionKeys({ p256dh: 'AAAA', auth: RFC.auth })).toBe(false);
  });
});

describe('identification VAPID (RFC 8292)', () => {
  it('signe un jeton ES256 limité à l’origine du service push', () => {
    const keys = generateVapidKeys();
    const now = Date.UTC(2026, 11, 10, 12);
    const header = vapidAuthorization('https://fcm.googleapis.com/fcm/send/abc', keys, 'https://seedbox.test', now);

    const match = /^vapid t=([\w-]+)\.([\w-]+)\.([\w-]+), k=([\w-]+)$/.exec(header);
    expect(match).not.toBeNull();
    const [, head, claims, signature, k] = match!;
    expect(k).toBe(keys.publicKey);
    expect(JSON.parse(Buffer.from(head!, 'base64url').toString())).toEqual({ typ: 'JWT', alg: 'ES256' });
    expect(JSON.parse(Buffer.from(claims!, 'base64url').toString())).toEqual({
      aud: 'https://fcm.googleapis.com',
      exp: now / 1000 + 12 * 3600,
      sub: 'https://seedbox.test',
    });

    const point = Buffer.from(keys.publicKey, 'base64url');
    const publicKey = crypto.createPublicKey({
      format: 'jwk',
      key: {
        kty: 'EC',
        crv: 'P-256',
        x: point.subarray(1, 33).toString('base64url'),
        y: point.subarray(33).toString('base64url'),
      },
    });
    const valid = crypto.verify(
      'sha256',
      Buffer.from(`${head}.${claims}`),
      { key: publicKey, dsaEncoding: 'ieee-p1363' },
      Buffer.from(signature!, 'base64url'),
    );
    expect(valid).toBe(true);
  });
});
