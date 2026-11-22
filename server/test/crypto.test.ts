import { describe, expect, it } from 'vitest';
import { SecretBox } from '../src/lib/crypto.ts';
import {
  generatePassword,
  hashPassword,
  needsRehash,
  passwordPolicyError,
  verifyPassword,
} from '../src/lib/password.ts';
import {
  base32Decode,
  base32Encode,
  generateRecoveryCodes,
  hashRecoveryCode,
  hotp,
  otpauthUri,
  verifyTotp,
} from '../src/lib/totp.ts';
import {
  applyNetworkInterface,
  qbtPasswordHash,
  qbtVerifyPassword,
  readIniValue,
  upsertIniValues,
} from '../src/qbt-config.ts';

describe('TOTP (RFC 6238)', () => {
  const secret = Buffer.from('12345678901234567890', 'ascii');

  it.each([
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
    [20000000000, '65353130'],
  ])('vecteur officiel T=%i → %s', (seconds, expected) => {
    expect(hotp(secret, Math.floor(seconds / 30), 8)).toBe(expected);
  });

  it('accepte le code courant et ±30 s, refuse au-delà', () => {
    const now = 1_700_000_000_000;
    const step = Math.floor(now / 30_000);
    expect(verifyTotp(secret, hotp(secret, step), { now })).toBe(step);
    expect(verifyTotp(secret, hotp(secret, step - 1), { now })).toBe(step - 1);
    expect(verifyTotp(secret, hotp(secret, step + 1), { now })).toBe(step + 1);
    expect(verifyTotp(secret, hotp(secret, step - 2), { now })).toBeNull();
    expect(verifyTotp(secret, 'abcdef', { now })).toBeNull();
  });

  it('interdit le rejeu d’un code déjà utilisé', () => {
    const now = 1_700_000_000_000;
    const step = Math.floor(now / 30_000);
    const code = hotp(secret, step);
    expect(verifyTotp(secret, code, { now, lastUsedStep: step })).toBeNull();
    expect(verifyTotp(secret, code, { now, lastUsedStep: step - 1 })).toBe(step);
  });

  it('encode et décode le base32 (RFC 4648)', () => {
    expect(base32Encode(Buffer.from('foobar'))).toBe('MZXW6YTBOI');
    expect(base32Decode('MZXW6YTBOI').toString()).toBe('foobar');
    const random = Buffer.from(Array.from({ length: 20 }, (_, i) => (i * 37) % 256));
    expect(base32Decode(base32Encode(random))).toEqual(random);
  });

  it('produit une URI otpauth standard', () => {
    const uri = otpauthUri('Nimbus', 'alice', 'JBSWY3DPEHPK3PXP');
    expect(uri).toMatch(/^otpauth:\/\/totp\/Nimbus:alice\?secret=JBSWY3DPEHPK3PXP&issuer=Nimbus/);
  });

  it('génère des codes de secours uniques et normalise la saisie', () => {
    const codes = generateRecoveryCodes();
    expect(new Set(codes).size).toBe(10);
    expect(codes[0]).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
    expect(hashRecoveryCode(codes[0]!.toUpperCase().replace('-', ' '))).toBe(hashRecoveryCode(codes[0]!));
  });
});

describe('mots de passe (Argon2id)', () => {
  it('hache au format PHC et vérifie', async () => {
    const hash = await hashPassword('correct horse battery staple');
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=65536,t=3,p=4\$/);
    expect(await verifyPassword('correct horse battery staple', hash)).toBe(true);
    expect(await verifyPassword('correct horse battery stapl', hash)).toBe(false);
    expect(needsRehash(hash)).toBe(false);
    expect(needsRehash('$argon2id$v=19$m=19456,t=2,p=1$c2FsdHNhbHQ$aGFzaA')).toBe(true);
  });

  it('applique la politique de mots de passe', () => {
    expect(passwordPolicyError('court')).toMatch(/10 caractères/);
    expect(passwordPolicyError('alice-super-secret', 'alice')).toMatch(/nom d’utilisateur/);
    expect(passwordPolicyError('azertyuiop')).toMatch(/courant/);
    expect(passwordPolicyError('aaaaaaaaaaaa')).toMatch(/varié/);
    expect(passwordPolicyError('Une phrase de passe solide')).toBeNull();
    expect(passwordPolicyError(generatePassword())).toBeNull();
  });
});

describe('SecretBox (AES-256-GCM)', () => {
  it('chiffre, déchiffre et détecte toute altération', () => {
    const box = new SecretBox('x'.repeat(48));
    const sealed = box.seal('JBSWY3DPEHPK3PXP');
    expect(sealed).not.toContain('JBSWY3DPEHPK3PXP');
    expect(box.open(sealed)).toBe('JBSWY3DPEHPK3PXP');
    const parts = sealed.split('.');
    parts[2] = Buffer.from('tampered').toString('base64url');
    expect(() => box.open(parts.join('.'))).toThrow();
    expect(() => new SecretBox('y'.repeat(48)).open(sealed)).toThrow();
  });
});

describe('configuration qBittorrent', () => {
  it('produit une empreinte PBKDF2 compatible et la vérifie', () => {
    const hash = qbtPasswordHash('s3cret-password');
    expect(hash).toMatch(/^@ByteArray\([A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+\)$/);
    expect(qbtVerifyPassword('s3cret-password', `"${hash}"`)).toBe(true);
    expect(qbtVerifyPassword('wrong', hash)).toBe(false);
  });

  it('vérifie une empreinte réellement générée par qBittorrent 5.3', () => {
    const real =
      '"@ByteArray(/fuavDfeKRL2X7+WZEeXpg==:7wLaPqF3I3393Qz/53MpX7TALNYOeMeWFfImneSI8H/NndLG9Cvo1LqwRWbsXfnWu9XDq9OJy3C18rm227YzdQ==)"';
    expect(qbtVerifyPassword('TestPassw0rd!xyz', real)).toBe(true);
  });

  it('met à jour une section INI sans toucher au reste', () => {
    const conf =
      '[BitTorrent]\nSession\\Port=6881\n\n[WebUI]\nAddress=*\nUsername=old\n\n[Meta]\nMigrationVersion=12\n';
    const updated = upsertIniValues(conf, 'WebUI', { Username: 'nimbus', Password_PBKDF2: '"x"' });
    expect(readIniValue(updated, 'WebUI', 'Username')).toBe('nimbus');
    expect(readIniValue(updated, 'WebUI', 'Password_PBKDF2')).toBe('"x"');
    expect(readIniValue(updated, 'WebUI', 'Address')).toBe('*');
    expect(readIniValue(updated, 'BitTorrent', 'Session\\Port')).toBe('6881');
    expect(readIniValue(updated, 'Meta', 'MigrationVersion')).toBe('12');
    expect(readIniValue(upsertIniValues('', 'WebUI', { A: '1' }), 'WebUI', 'A')).toBe('1');
  });

  it('lie puis délie qBittorrent à une interface réseau (option WARP)', () => {
    const conf = '[BitTorrent]\nSession\\Port=6881\n\n[WebUI]\nUsername=nimbus\n';
    const bound = applyNetworkInterface(conf, 'CloudflareWARP');
    expect(readIniValue(bound, 'BitTorrent', 'Session\\Interface')).toBe('CloudflareWARP');
    expect(readIniValue(bound, 'BitTorrent', 'Session\\InterfaceName')).toBe('CloudflareWARP');
    expect(readIniValue(bound, 'BitTorrent', 'Session\\Port')).toBe('6881');
    expect(readIniValue(bound, 'WebUI', 'Username')).toBe('nimbus');
    const unbound = applyNetworkInterface(bound, '');
    expect(readIniValue(unbound, 'BitTorrent', 'Session\\Interface')).toBe('');
    expect(readIniValue(unbound, 'BitTorrent', 'Session\\InterfaceName')).toBe('');
  });
});
