import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowDown,
  ArrowUp,
  Ban,
  Ellipsis,
  KeyRound,
  Pencil,
  ShieldOff,
  Trash2,
  UserPlus,
  Users,
  Wand2,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Avatar } from '../../components/layout/AppShell.tsx';
import { PasswordStrength, generatePassword } from '../../components/PasswordFields.tsx';
import { Button, IconButton } from '../../components/ui/button.tsx';
import { useConfirm } from '../../components/ui/confirm.tsx';
import { CopyButton } from '../../components/ui/copy.tsx';
import { Badge, Banner, EmptyState, Meter, Skeleton } from '../../components/ui/feedback.tsx';
import { Field, Input, Select, Switch } from '../../components/ui/form.tsx';
import { Menu } from '../../components/ui/menu.tsx';
import { Modal } from '../../components/ui/modal.tsx';
import { Panel } from '../../components/ui/panel.tsx';
import { useToast } from '../../components/ui/toast.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { formatBytes, formatCount, formatSpeed, relativeTime } from '../../lib/format.ts';
import { defineMessages, useMessages } from '../../lib/i18n.tsx';
import { commonMessages } from '../../lib/messages.ts';
import { queryKeys, useMe } from '../../lib/queries.ts';
import type { AdminUser } from '../../lib/types.ts';

const messages = defineMessages({
  fr: {
    updated: 'Utilisateur mis à jour',
    newTempPassword: 'Un nouveau mot de passe temporaire a été défini.',
    saveFailed: 'Enregistrement impossible',
    credentials: 'Identifiants à transmettre',
    credentialsText: 'Le mot de passe est temporaire : il devra être changé à la première connexion.',
    done: 'Terminé',
    username: 'Identifiant',
    password: 'Mot de passe',
    copyLabel: (label: string) => `Copier : ${label}`,
    sendSafely: 'Transmettez-les par un canal sûr. Ils ne seront plus affichés.',
    edit: (name: string) => `Modifier ${name}`,
    newUser: 'Nouvel utilisateur',
    newUserText: 'Chaque utilisateur dispose de son propre espace, isolé des autres.',
    create: 'Créer le compte',
    usernameLabel: 'Nom d’utilisateur',
    usernameHint: '3 à 32 caractères : lettres minuscules, chiffres, « . », « _ », « - ».',
    newPasswordOptional: 'Nouveau mot de passe (facultatif)',
    tempPassword: 'Mot de passe temporaire',
    keepEmpty: 'Laisser vide pour ne pas changer',
    generate: 'Générer un mot de passe',
    role: 'Rôle',
    quota: 'Quota (Go)',
    quotaHint: 'Vide = illimité',
    downloadLimit: 'Réception max. (Ko/s)',
    uploadLimit: 'Envoi max. (Ko/s)',
    limitHint: 'Vide = illimité · partagé entre ses torrents',
    disabledAccount: 'Compte désactivé',
    disabledAccountText: 'L’utilisateur est déconnecté et ne peut plus se connecter. Ses données sont conservées.',
    reset2faTitle: (name: string) => `Réinitialiser la 2FA et les passkeys de ${name} ?`,
    reset2faText:
      'Sa double authentification et ses passkeys seront supprimées (appareil perdu, par exemple). L’utilisateur pourra se connecter avec son seul mot de passe, puis les reconfigurer.',
    reset: 'Réinitialiser',
    reset2faDone: 'Double authentification et passkeys réinitialisées',
    actionFailed: 'Action impossible',
    deleteTitle: (name: string) => `Supprimer ${name} ?`,
    deleteText: (torrents: string, size: string) =>
      `Le compte, ses ${torrents} torrent(s) et tous ses fichiers (${size}) seront définitivement supprimés. Pour conserver les données, désactivez plutôt le compte.`,
    deleteForever: 'Supprimer définitivement',
    deleted: 'Utilisateur supprimé',
    deleteFailed: 'Suppression impossible',
    title: 'Utilisateurs',
    subtitle: 'Comptes ayant accès à la seedbox. Chacun ne voit que ses propres torrents et fichiers.',
    add: 'Ajouter',
    none: 'Aucun utilisateur',
    you: '(vous)',
    admin: 'Admin',
    disabled: 'Désactivé',
    temporaryPassword: 'Mot de passe temporaire',
    lastLogin: (when: string) => `Dernière connexion ${when}`,
    neverLoggedIn: 'Jamais connecté',
    torrents: (n: number) => `${n} torrent${n > 1 ? 's' : ''}`,
    storageOf: (name: string) => `Stockage de ${name}`,
    editAction: 'Modifier',
    reset2fa: 'Réinitialiser 2FA et passkeys',
    passkeyBadge: (n: number): string => (n > 1 ? `${n} passkeys` : 'Passkey'),
    delete: 'Supprimer…',
    actionsFor: (name: string) => `Actions pour ${name}`,
  },
  en: {
    updated: 'User updated',
    newTempPassword: 'A new temporary password has been set.',
    saveFailed: 'Could not save',
    credentials: 'Credentials to pass on',
    credentialsText: 'The password is temporary: it must be changed at first sign-in.',
    done: 'Done',
    username: 'Username',
    password: 'Password',
    copyLabel: (label: string) => `Copy: ${label}`,
    sendSafely: 'Send them through a secure channel. They will not be shown again.',
    edit: (name: string) => `Edit ${name}`,
    newUser: 'New user',
    newUserText: 'Each user has their own space, isolated from the others.',
    create: 'Create account',
    usernameLabel: 'Username',
    usernameHint: '3 to 32 characters: lowercase letters, digits, “.”, “_”, “-”.',
    newPasswordOptional: 'New password (optional)',
    tempPassword: 'Temporary password',
    keepEmpty: 'Leave empty to keep it unchanged',
    generate: 'Generate a password',
    role: 'Role',
    quota: 'Quota (GB)',
    quotaHint: 'Empty = unlimited',
    downloadLimit: 'Max. download (KB/s)',
    uploadLimit: 'Max. upload (KB/s)',
    limitHint: 'Empty = unlimited · shared by their torrents',
    disabledAccount: 'Account disabled',
    disabledAccountText: 'The user is signed out and can no longer sign in. Their data is kept.',
    reset2faTitle: (name: string) => `Reset 2FA and passkeys for ${name}?`,
    reset2faText:
      'Their two-factor authentication and passkeys will be removed (for a lost device, for example). The user will be able to sign in with their password alone, then set them up again.',
    reset: 'Reset',
    reset2faDone: 'Two-factor authentication and passkeys reset',
    actionFailed: 'Action failed',
    deleteTitle: (name: string) => `Delete ${name}?`,
    deleteText: (torrents: string, size: string) =>
      `The account, its ${torrents} torrent(s) and all of its files (${size}) will be permanently deleted. To keep the data, disable the account instead.`,
    deleteForever: 'Delete permanently',
    deleted: 'User deleted',
    deleteFailed: 'Could not delete',
    title: 'Users',
    subtitle: 'Accounts with access to the seedbox. Each user only sees their own torrents and files.',
    add: 'Add',
    none: 'No users',
    you: '(you)',
    admin: 'Admin',
    disabled: 'Disabled',
    temporaryPassword: 'Temporary password',
    lastLogin: (when: string) => `Last sign-in ${when}`,
    neverLoggedIn: 'Never signed in',
    torrents: (n: number) => `${n} torrent${n === 1 ? '' : 's'}`,
    storageOf: (name: string) => `Storage of ${name}`,
    editAction: 'Edit',
    reset2fa: 'Reset 2FA and passkeys',
    passkeyBadge: (n: number): string => (n > 1 ? `${n} passkeys` : 'Passkey'),
    delete: 'Delete…',
    actionsFor: (name: string) => `Actions for ${name}`,
  },
});

const GiB = 1024 ** 3;

function quotaToInput(bytes: number | null): string {
  return bytes ? String(Math.round((bytes / GiB) * 10) / 10) : '';
}

function inputToQuota(value: string): number | null {
  const n = Number(value.replace(',', '.'));
  return value.trim() && Number.isFinite(n) && n > 0 ? Math.round(n * GiB) : null;
}

/** Débits saisis en Ko/s, stockés en octets/s (null : illimité). */
function limitToInput(bytes: number | null): string {
  return bytes ? String(Math.round(bytes / 1024)) : '';
}

function inputToLimit(value: string): number | null {
  const n = Number(value);
  return value.trim() && Number.isFinite(n) && n > 0 ? Math.round(n) * 1024 : null;
}

function UserForm({ user, open, onClose }: { user: AdminUser | null; open: boolean; onClose: () => void }) {
  const t = useMessages(messages);
  const c = useMessages(commonMessages);
  const queryClient = useQueryClient();
  const toast = useToast();
  const editing = user !== null;
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'admin' | 'user'>('user');
  const [quota, setQuota] = useState('');
  const [downloadLimit, setDownloadLimit] = useState('');
  const [uploadLimit, setUploadLimit] = useState('');
  const [disabled, setDisabled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [created, setCreated] = useState<{ username: string; password: string } | null>(null);

  useEffect(() => {
    if (!open) return;
    setUsername(user?.username ?? '');
    setPassword(editing ? '' : generatePassword(16));
    setRole(user?.role ?? 'user');
    setQuota(quotaToInput(user?.quotaBytes ?? null));
    setDownloadLimit(limitToInput(user?.downloadLimit ?? null));
    setUploadLimit(limitToInput(user?.uploadLimit ?? null));
    setDisabled(user?.disabled ?? false);
    setError(null);
    setCreated(null);
  }, [open, user, editing]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    const limits = {
      quotaBytes: inputToQuota(quota),
      downloadLimit: inputToLimit(downloadLimit),
      uploadLimit: inputToLimit(uploadLimit),
    };
    try {
      if (editing) {
        await api.updateUser(user.id, {
          role,
          disabled,
          ...limits,
          ...(password ? { password } : {}),
        });
        toast.success(t.updated, password ? t.newTempPassword : undefined);
        if (password) setCreated({ username: user.username, password });
        else onClose();
      } else {
        await api.createUser({
          username: username.trim().toLowerCase(),
          password,
          role,
          ...limits,
        });
        setCreated({ username: username.trim().toLowerCase(), password });
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.users });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t.saveFailed);
    } finally {
      setBusy(false);
    }
  };

  if (created) {
    return (
      <Modal
        open={open}
        onClose={onClose}
        icon={<KeyRound />}
        title={t.credentials}
        description={t.credentialsText}
        footer={
          <Button variant="primary" onClick={onClose}>
            {t.done}
          </Button>
        }
      >
        <div className="space-y-2.5">
          {[
            [t.username, created.username],
            [t.password, created.password],
          ].map(([label, value]) => (
            <div
              key={label}
              className="flex items-center gap-3 rounded-xl border border-line bg-surface-2/60 p-1.5 pl-3.5"
            >
              <span className="w-28 shrink-0 text-xs text-ink-3">{label}</span>
              <code className="min-w-0 flex-1 truncate font-mono text-sm text-ink">{value}</code>
              <CopyButton value={value!} compact label={t.copyLabel(label!)} />
            </div>
          ))}
          <Banner tone="info">{t.sendSafely}</Banner>
        </div>
      </Modal>
    );
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      locked={busy}
      icon={editing ? <Pencil /> : <UserPlus />}
      title={editing ? t.edit(user.username) : t.newUser}
      description={editing ? undefined : t.newUserText}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {c.cancel}
          </Button>
          <Button
            variant="primary"
            onClick={submit}
            loading={busy}
            disabled={!editing && (!username || password.length < 10)}
          >
            {editing ? c.save : t.create}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Banner tone="critical">{error}</Banner>}
        {!editing && (
          <Field label={t.usernameLabel} hint={t.usernameHint}>
            {(id, describedBy) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                value={username}
                onChange={(e) => setUsername(e.target.value.toLowerCase())}
                autoComplete="off"
                spellCheck={false}
                autoFocus
              />
            )}
          </Field>
        )}
        <Field label={editing ? t.newPasswordOptional : t.tempPassword}>
          {(id) => (
            <div className="space-y-2">
              <div className="flex gap-2">
                <div className="flex-1">
                  <Input
                    id={id}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="new-password"
                    spellCheck={false}
                    className="font-mono"
                    placeholder={editing ? t.keepEmpty : undefined}
                  />
                </div>
                <IconButton
                  label={t.generate}
                  onClick={() => setPassword(generatePassword(16))}
                  className="size-10 border border-line-strong bg-surface"
                >
                  <Wand2 className="size-4" />
                </IconButton>
              </div>
              {password && <PasswordStrength password={password} username={username} />}
            </div>
          )}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t.role}>
            {(id) => (
              <Select id={id} value={role} onChange={(e) => setRole(e.target.value as 'admin' | 'user')}>
                <option value="user">{c.user}</option>
                <option value="admin">{c.admin}</option>
              </Select>
            )}
          </Field>
          <Field label={t.quota} hint={t.quotaHint}>
            {(id, describedBy) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                value={quota}
                onChange={(e) => setQuota(e.target.value)}
                inputMode="decimal"
                placeholder={c.unlimited}
              />
            )}
          </Field>
          {(
            [
              [t.downloadLimit, downloadLimit, setDownloadLimit],
              [t.uploadLimit, uploadLimit, setUploadLimit],
            ] as const
          ).map(([label, value, setValue]) => (
            <Field key={label} label={label} hint={t.limitHint}>
              {(id, describedBy) => (
                <Input
                  id={id}
                  aria-describedby={describedBy}
                  value={value}
                  onChange={(e) => setValue(e.target.value.replace(/\D/g, ''))}
                  inputMode="numeric"
                  placeholder={c.unlimited}
                />
              )}
            </Field>
          ))}
        </div>
        {editing && (
          <Switch
            checked={disabled}
            onChange={setDisabled}
            label={t.disabledAccount}
            description={t.disabledAccountText}
          />
        )}
      </div>
    </Modal>
  );
}

export function UsersPage() {
  const { data: me } = useMe();
  const t = useMessages(messages);
  const queryClient = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, isLoading } = useQuery({ queryKey: queryKeys.users, queryFn: api.users, refetchInterval: 30_000 });
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AdminUser | null>(null);
  const users = data?.users ?? [];

  const reset2fa = async (user: AdminUser) => {
    const { confirmed } = await confirm({
      title: t.reset2faTitle(user.username),
      message: t.reset2faText,
      confirmLabel: t.reset,
      danger: true,
    });
    if (!confirmed) return;
    try {
      await api.updateUser(user.id, { resetTwoFactor: true });
      toast.success(t.reset2faDone);
      void queryClient.invalidateQueries({ queryKey: queryKeys.users });
    } catch (error) {
      toast.error(t.actionFailed, error instanceof ApiError ? error.message : undefined);
    }
  };

  const remove = async (user: AdminUser) => {
    const { confirmed } = await confirm({
      title: t.deleteTitle(user.username),
      message: t.deleteText(formatCount(user.usage.torrents), formatBytes(user.usage.bytes)),
      confirmLabel: t.deleteForever,
      danger: true,
    });
    if (!confirmed) return;
    try {
      await api.deleteUser(user.id);
      toast.success(t.deleted);
      void queryClient.invalidateQueries({ queryKey: queryKeys.users });
    } catch (error) {
      toast.error(t.deleteFailed, error instanceof ApiError ? error.message : undefined);
    }
  };

  return (
    <>
      <Panel
        title={t.title}
        description={t.subtitle}
        padded={false}
        action={
          <Button
            variant="primary"
            size="sm"
            icon={<UserPlus className="size-4" />}
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            {t.add}
          </Button>
        }
      >
        {isLoading ? (
          <div className="space-y-2 px-5 pb-5 sm:px-6">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-16" />
            ))}
          </div>
        ) : users.length === 0 ? (
          <EmptyState icon={<Users />} title={t.none} />
        ) : (
          <ul className="divide-y divide-line border-t border-line">
            {users.map((user) => (
              <li key={user.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:px-6">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <Avatar name={user.username} />
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-ink">
                      {user.username}
                      {user.id === me?.user.id && <span className="text-xs font-normal text-ink-3">{t.you}</span>}
                      {user.role === 'admin' && <Badge tone="brand">{t.admin}</Badge>}
                      {user.twoFactorEnabled && <Badge tone="good">2FA</Badge>}
                      {user.passkeys > 0 && <Badge tone="good">{t.passkeyBadge(user.passkeys)}</Badge>}
                      {user.disabled && (
                        <Badge tone="critical" icon={<Ban className="size-3" />}>
                          {t.disabled}
                        </Badge>
                      )}
                      {user.mustChangePassword && !user.disabled && <Badge tone="warning">{t.temporaryPassword}</Badge>}
                      {user.downloadLimit !== null && (
                        <Badge tone="dl" icon={<ArrowDown className="size-3" />}>
                          {formatSpeed(user.downloadLimit)}
                        </Badge>
                      )}
                      {user.uploadLimit !== null && (
                        <Badge tone="ul" icon={<ArrowUp className="size-3" />}>
                          {formatSpeed(user.uploadLimit)}
                        </Badge>
                      )}
                    </p>
                    <p className="mt-0.5 text-xs text-ink-3">
                      {user.lastLoginAt ? t.lastLogin(relativeTime(user.lastLoginAt)) : t.neverLoggedIn}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-4 sm:w-72">
                  <div className="min-w-0 flex-1">
                    <div className="mb-1.5 flex justify-between text-xs">
                      <span className="text-ink-3">{t.torrents(user.usage.torrents)}</span>
                      <span className="tabular-nums text-ink-2">
                        {formatBytes(user.usage.bytes)}
                        {user.quotaBytes ? ` / ${formatBytes(user.quotaBytes)}` : ''}
                      </span>
                    </div>
                    <Meter
                      value={user.quotaBytes ? user.usage.bytes / user.quotaBytes : 0}
                      tone="severity"
                      size="xs"
                      label={t.storageOf(user.username)}
                    />
                  </div>
                  <Menu
                    items={[
                      {
                        label: t.editAction,
                        icon: <Pencil />,
                        onSelect: () => {
                          setEditing(user);
                          setFormOpen(true);
                        },
                      },
                      (user.twoFactorEnabled || user.passkeys > 0) && {
                        label: t.reset2fa,
                        icon: <ShieldOff />,
                        onSelect: () => void reset2fa(user),
                      },
                      user.id !== me?.user.id && 'separator',
                      user.id !== me?.user.id && {
                        label: t.delete,
                        icon: <Trash2 />,
                        onSelect: () => void remove(user),
                        danger: true,
                      },
                    ]}
                    trigger={(props) => (
                      <IconButton label={t.actionsFor(user.username)} size="sm" {...props}>
                        <Ellipsis className="size-4" />
                      </IconButton>
                    )}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <UserForm open={formOpen} user={editing} onClose={() => setFormOpen(false)} />
    </>
  );
}
