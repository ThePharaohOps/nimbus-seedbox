import crypto from 'node:crypto';

/** Navigateur simulé : clés d'abonnement push et adresse unique. */
export function fakeBrowser() {
  const ecdh = crypto.createECDH('prime256v1');
  ecdh.generateKeys();
  const keys = { p256dh: ecdh.getPublicKey('base64url'), auth: crypto.randomBytes(16).toString('base64url') };
  return { ecdh, keys, endpoint: `https://push.example.com/send/${crypto.randomUUID()}` };
}

/** Déchiffrement côté navigateur (RFC 8291), pour vérifier l'aller-retour. */
export function decryptPayload(body: Buffer, browser: crypto.ECDH, auth: string): Buffer {
  const salt = body.subarray(0, 16);
  const idLength = body[20]!;
  const asPublic = body.subarray(21, 21 + idLength);
  const content = body.subarray(21 + idLength);
  const hkdf = (ikm: Buffer, s: Buffer, info: string | Buffer, n: number) =>
    Buffer.from(crypto.hkdfSync('sha256', ikm, s, info, n));
  const ikm = hkdf(
    browser.computeSecret(asPublic),
    Buffer.from(auth, 'base64url'),
    Buffer.concat([Buffer.from('WebPush: info\0'), browser.getPublicKey(), asPublic]),
    32,
  );
  const decipher = crypto.createDecipheriv(
    'aes-128-gcm',
    hkdf(ikm, salt, 'Content-Encoding: aes128gcm\0', 16),
    hkdf(ikm, salt, 'Content-Encoding: nonce\0', 12),
  );
  decipher.setAuthTag(content.subarray(-16));
  const padded = Buffer.concat([decipher.update(content.subarray(0, -16)), decipher.final()]);
  if (padded.at(-1) !== 2) throw new Error('délimiteur de fin absent');
  return padded.subarray(0, -1);
}
