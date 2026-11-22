import crypto from 'node:crypto';
import { promisify } from 'node:util';

const argon2 = promisify(crypto.argon2);

/** Paramètres Argon2id (RFC 9106, 2e recommandation) : 64 Mio, 3 passes, 4 voies. */
const PARAMS = { memory: 65_536, passes: 3, parallelism: 4, tagLength: 32 } as const;

const PHC_RE = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/;

const b64 = (buf: Buffer) => buf.toString('base64').replace(/=+$/, '');

/** Hache un mot de passe au format PHC standard (`$argon2id$v=19$m=…,t=…,p=…$sel$empreinte`). */
export async function hashPassword(password: string): Promise<string> {
  const nonce = crypto.randomBytes(16);
  const hash = await argon2('argon2id', { message: password, nonce, ...PARAMS });
  return `$argon2id$v=19$m=${PARAMS.memory},t=${PARAMS.passes},p=${PARAMS.parallelism}$${b64(nonce)}$${b64(hash)}`;
}

export async function verifyPassword(password: string, phc: string): Promise<boolean> {
  const match = PHC_RE.exec(phc);
  if (!match) return false;
  const [, memory, passes, parallelism, salt, hash] = match;
  const expected = Buffer.from(hash!, 'base64');
  const actual = await argon2('argon2id', {
    message: password,
    nonce: Buffer.from(salt!, 'base64'),
    memory: Number(memory),
    passes: Number(passes),
    parallelism: Number(parallelism),
    tagLength: expected.length,
  });
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

/** Vrai si l'empreinte a été produite avec des paramètres plus faibles que les actuels. */
export function needsRehash(phc: string): boolean {
  const match = PHC_RE.exec(phc);
  if (!match) return true;
  return Number(match[1]) < PARAMS.memory || Number(match[2]) < PARAMS.passes || Number(match[3]) < PARAMS.parallelism;
}

let dummy: Promise<string> | undefined;

/**
 * Effectue une vérification factice quand l'utilisateur n'existe pas, pour que le temps de
 * réponse ne révèle pas quels comptes existent.
 */
export async function burnVerifyTime(password: string): Promise<void> {
  dummy ??= hashPassword(crypto.randomBytes(16).toString('hex'));
  await verifyPassword(password, await dummy);
}

const COMMON_PASSWORDS = new Set([
  'password123',
  'password1234',
  'motdepasse',
  'motdepasse1',
  'motdepasse123',
  'azertyuiop',
  'qwertyuiop',
  '1234567890',
  '0123456789',
  '12345678910',
  'administrator',
  'changeme123',
  'iloveyou123',
  'azerty1234',
  'qwerty1234',
  'seedbox123',
  'bienvenue1',
  'welcome123',
  'letmein123',
  'abcdefghij',
]);

/** Politique de mots de passe (inspirée du NIST SP 800-63B : longueur plutôt que complexité). */
export function passwordPolicyError(password: string, username?: string): string | null {
  if (password.length < 10) return 'Le mot de passe doit contenir au moins 10 caractères.';
  if (password.length > 256) return 'Le mot de passe ne peut pas dépasser 256 caractères.';
  const lower = password.toLowerCase();
  if (username && username.length >= 3 && lower.includes(username.toLowerCase())) {
    return 'Le mot de passe ne doit pas contenir le nom d’utilisateur.';
  }
  if (COMMON_PASSWORDS.has(lower)) return 'Ce mot de passe est trop courant.';
  if (new Set(password).size < 5) return 'Le mot de passe n’est pas assez varié.';
  return null;
}

/** Mot de passe aléatoire lisible (sans caractères ambigus). */
export function generatePassword(length = 20): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < length; i++) out += alphabet[crypto.randomInt(alphabet.length)];
  return out;
}
