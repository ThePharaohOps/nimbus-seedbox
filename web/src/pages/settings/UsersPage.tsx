import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Ban, Ellipsis, KeyRound, Pencil, ShieldOff, Trash2, UserPlus, Users, Wand2 } from 'lucide-react';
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
import { formatBytes, formatCount, relativeTime } from '../../lib/format.ts';
import { queryKeys, useMe } from '../../lib/queries.ts';
import type { AdminUser } from '../../lib/types.ts';

const GiB = 1024 ** 3;

function quotaToInput(bytes: number | null): string {
  return bytes ? String(Math.round((bytes / GiB) * 10) / 10) : '';
}

function inputToQuota(value: string): number | null {
  const n = Number(value.replace(',', '.'));
  return value.trim() && Number.isFinite(n) && n > 0 ? Math.round(n * GiB) : null;
}

function UserForm({ user, open, onClose }: { user: AdminUser | null; open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const editing = user !== null;
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'admin' | 'user'>('user');
  const [quota, setQuota] = useState('');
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
    setDisabled(user?.disabled ?? false);
    setError(null);
    setCreated(null);
  }, [open, user, editing]);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      if (editing) {
        await api.updateUser(user.id, {
          role,
          disabled,
          quotaBytes: inputToQuota(quota),
          ...(password ? { password } : {}),
        });
        toast.success(
          'Utilisateur mis à jour',
          password ? 'Un nouveau mot de passe temporaire a été défini.' : undefined,
        );
        if (password) setCreated({ username: user.username, password });
        else onClose();
      } else {
        await api.createUser({
          username: username.trim().toLowerCase(),
          password,
          role,
          quotaBytes: inputToQuota(quota),
        });
        setCreated({ username: username.trim().toLowerCase(), password });
      }
      void queryClient.invalidateQueries({ queryKey: queryKeys.users });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Enregistrement impossible');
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
        title="Identifiants à transmettre"
        description="Le mot de passe est temporaire : il devra être changé à la première connexion."
        footer={
          <Button variant="primary" onClick={onClose}>
            Terminé
          </Button>
        }
      >
        <div className="space-y-2.5">
          {[
            ['Identifiant', created.username],
            ['Mot de passe', created.password],
          ].map(([label, value]) => (
            <div
              key={label}
              className="flex items-center gap-3 rounded-xl border border-line bg-surface-2/60 p-1.5 pl-3.5"
            >
              <span className="w-28 shrink-0 text-xs text-ink-3">{label}</span>
              <code className="min-w-0 flex-1 truncate font-mono text-sm text-ink">{value}</code>
              <CopyButton value={value!} compact label={`Copier : ${label}`} />
            </div>
          ))}
          <Banner tone="info">Transmettez-les par un canal sûr. Ils ne seront plus affichés.</Banner>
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
      title={editing ? `Modifier ${user.username}` : 'Nouvel utilisateur'}
      description={editing ? undefined : 'Chaque utilisateur dispose de son propre espace, isolé des autres.'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Annuler
          </Button>
          <Button
            variant="primary"
            onClick={submit}
            loading={busy}
            disabled={!editing && (!username || password.length < 10)}
          >
            {editing ? 'Enregistrer' : 'Créer le compte'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && <Banner tone="critical">{error}</Banner>}
        {!editing && (
          <Field
            label="Nom d’utilisateur"
            hint="3 à 32 caractères : lettres minuscules, chiffres, « . », « _ », « - »."
          >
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
        <Field label={editing ? 'Nouveau mot de passe (facultatif)' : 'Mot de passe temporaire'}>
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
                    placeholder={editing ? 'Laisser vide pour ne pas changer' : undefined}
                  />
                </div>
                <IconButton
                  label="Générer un mot de passe"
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
          <Field label="Rôle">
            {(id) => (
              <Select id={id} value={role} onChange={(e) => setRole(e.target.value as 'admin' | 'user')}>
                <option value="user">Utilisateur</option>
                <option value="admin">Administrateur</option>
              </Select>
            )}
          </Field>
          <Field label="Quota (Go)" hint="Vide = illimité">
            {(id, describedBy) => (
              <Input
                id={id}
                aria-describedby={describedBy}
                value={quota}
                onChange={(e) => setQuota(e.target.value)}
                inputMode="decimal"
                placeholder="Illimité"
              />
            )}
          </Field>
        </div>
        {editing && (
          <Switch
            checked={disabled}
            onChange={setDisabled}
            label="Compte désactivé"
            description="L’utilisateur est déconnecté et ne peut plus se connecter. Ses données sont conservées."
          />
        )}
      </div>
    </Modal>
  );
}

export function UsersPage() {
  const { data: me } = useMe();
  const queryClient = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, isLoading } = useQuery({ queryKey: queryKeys.users, queryFn: api.users, refetchInterval: 30_000 });
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<AdminUser | null>(null);
  const users = data?.users ?? [];

  const reset2fa = async (user: AdminUser) => {
    const { confirmed } = await confirm({
      title: `Réinitialiser la 2FA de ${user.username} ?`,
      message:
        'L’utilisateur pourra se connecter avec son seul mot de passe, puis réactiver la double authentification.',
      confirmLabel: 'Réinitialiser',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await api.updateUser(user.id, { resetTwoFactor: true });
      toast.success('Double authentification réinitialisée');
      void queryClient.invalidateQueries({ queryKey: queryKeys.users });
    } catch (error) {
      toast.error('Action impossible', error instanceof ApiError ? error.message : undefined);
    }
  };

  const remove = async (user: AdminUser) => {
    const { confirmed } = await confirm({
      title: `Supprimer ${user.username} ?`,
      message: `Le compte, ses ${formatCount(user.usage.torrents)} torrent(s) et tous ses fichiers (${formatBytes(user.usage.bytes)}) seront définitivement supprimés. Pour conserver les données, désactivez plutôt le compte.`,
      confirmLabel: 'Supprimer définitivement',
      danger: true,
    });
    if (!confirmed) return;
    try {
      await api.deleteUser(user.id);
      toast.success('Utilisateur supprimé');
      void queryClient.invalidateQueries({ queryKey: queryKeys.users });
    } catch (error) {
      toast.error('Suppression impossible', error instanceof ApiError ? error.message : undefined);
    }
  };

  return (
    <>
      <Panel
        title="Utilisateurs"
        description="Comptes ayant accès à la seedbox. Chacun ne voit que ses propres torrents et fichiers."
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
            Ajouter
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
          <EmptyState icon={<Users />} title="Aucun utilisateur" />
        ) : (
          <ul className="divide-y divide-line border-t border-line">
            {users.map((user) => (
              <li key={user.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:px-6">
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <Avatar name={user.username} />
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-1.5 text-sm font-medium text-ink">
                      {user.username}
                      {user.id === me?.user.id && <span className="text-xs font-normal text-ink-3">(vous)</span>}
                      {user.role === 'admin' && <Badge tone="brand">Admin</Badge>}
                      {user.twoFactorEnabled && <Badge tone="good">2FA</Badge>}
                      {user.disabled && (
                        <Badge tone="critical" icon={<Ban className="size-3" />}>
                          Désactivé
                        </Badge>
                      )}
                      {user.mustChangePassword && !user.disabled && (
                        <Badge tone="warning">Mot de passe temporaire</Badge>
                      )}
                    </p>
                    <p className="mt-0.5 text-xs text-ink-3">
                      {user.lastLoginAt ? `Dernière connexion ${relativeTime(user.lastLoginAt)}` : 'Jamais connecté'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-4 sm:w-72">
                  <div className="min-w-0 flex-1">
                    <div className="mb-1.5 flex justify-between text-xs">
                      <span className="text-ink-3">
                        {formatCount(user.usage.torrents)} torrent{user.usage.torrents > 1 ? 's' : ''}
                      </span>
                      <span className="tabular-nums text-ink-2">
                        {formatBytes(user.usage.bytes)}
                        {user.quotaBytes ? ` / ${formatBytes(user.quotaBytes)}` : ''}
                      </span>
                    </div>
                    <Meter
                      value={user.quotaBytes ? user.usage.bytes / user.quotaBytes : 0}
                      tone="severity"
                      size="xs"
                      label={`Stockage de ${user.username}`}
                    />
                  </div>
                  <Menu
                    items={[
                      {
                        label: 'Modifier',
                        icon: <Pencil />,
                        onSelect: () => {
                          setEditing(user);
                          setFormOpen(true);
                        },
                      },
                      user.twoFactorEnabled && {
                        label: 'Réinitialiser la 2FA',
                        icon: <ShieldOff />,
                        onSelect: () => void reset2fa(user),
                      },
                      user.id !== me?.user.id && 'separator',
                      user.id !== me?.user.id && {
                        label: 'Supprimer…',
                        icon: <Trash2 />,
                        onSelect: () => void remove(user),
                        danger: true,
                      },
                    ]}
                    trigger={(props) => (
                      <IconButton label={`Actions pour ${user.username}`} size="sm" {...props}>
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
