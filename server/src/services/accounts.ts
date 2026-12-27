import type { AppContext } from '../context.ts';
import { badRequest, conflict } from '../errors.ts';
import { hashPassword, passwordPolicyError } from '../lib/password.ts';
import { categoryFor } from './ownership.ts';
import type { Role, UserRow } from './users.ts';

export interface AccountInput {
  username: string;
  password: string;
  role: Role;
  quotaBytes: number | null;
  downloadLimit: number | null;
  uploadLimit: number | null;
  mustChangePassword: boolean;
}

/**
 * Crée un compte prêt à servir : mot de passe vérifié, dossier et catégorie qBittorrent.
 * `beforeCreate` s'exécute juste avant l'insertion, sans rien laisser passer entre les deux.
 */
export async function createAccount(ctx: AppContext, input: AccountInput, beforeCreate?: () => void): Promise<UserRow> {
  const { users, files, sync, qbt } = ctx;
  const assertFree = () => {
    if (users.findByUsername(input.username)) throw conflict('Ce nom d’utilisateur est déjà pris', 'USERNAME_TAKEN');
  };
  assertFree();
  const policy = passwordPolicyError(input.password, input.username);
  if (policy) throw badRequest(policy, 'WEAK_PASSWORD');
  const passwordHash = await hashPassword(input.password);
  // Le hachage prend du temps : le nom a pu être pris entre-temps.
  assertFree();
  beforeCreate?.();
  const user = users.create({ ...input, passwordHash });
  await files.ensureUserDir(user.username);
  if (sync.connected) {
    await qbt.ensureCategory(categoryFor(user.username), files.toQbtPath(files.userDir(user.username)));
  }
  return user;
}
