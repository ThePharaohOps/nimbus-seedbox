import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Megaphone, Pencil, Plus, RadioTower, Trash2 } from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';
import { ApiError, api } from '../../lib/api.ts';
import { maskTrackerUrl, plural } from '../../lib/format.ts';
import { queryKeys } from '../../lib/queries.ts';
import type { Torrent } from '../../lib/types.ts';
import { Button, IconButton } from '../ui/button.tsx';
import { useConfirm } from '../ui/confirm.tsx';
import { Badge, Banner, EmptyState, Skeleton } from '../ui/feedback.tsx';
import { Input, Textarea } from '../ui/form.tsx';
import { useToast } from '../ui/toast.tsx';

const TRACKER_STATUS: Record<number, { label: string; tone: 'neutral' | 'good' | 'brand' | 'critical' }> = {
  0: { label: 'Désactivé', tone: 'neutral' },
  1: { label: 'Non contacté', tone: 'neutral' },
  2: { label: 'Fonctionnel', tone: 'good' },
  3: { label: 'Mise à jour…', tone: 'brand' },
  4: { label: 'Erreur', tone: 'critical' },
};

const isPseudo = (url: string) => url.startsWith('** [');
const pseudoLabel = (url: string) => url.replace(/\*\*\s?\[|\]\s?\*\*/g, '').trim();

/** Onglet « Trackers » : consultation, ajout, modification de l'URL d'annonce, retrait. */
export function TrackersPanel({ torrent }: { torrent: Torrent }) {
  const hash = torrent.hash;
  const key = [...queryKeys.torrent(hash), 'trackers'];
  const queryClient = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const { data, isLoading } = useQuery({
    queryKey: key,
    queryFn: () => api.torrentTrackers(hash),
    refetchInterval: 10_000,
  });
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [adding, setAdding] = useState(false);
  const [newUrls, setNewUrls] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (action: () => Promise<unknown>, title: string, description?: string): Promise<boolean> => {
    setBusy(true);
    setError(null);
    try {
      await action();
      toast.success(title, description);
      await queryClient.invalidateQueries({ queryKey: key });
      return true;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Action impossible');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (url: string) => {
    setEditing(url);
    setDraft(url);
    setError(null);
  };

  const saveEdit = async (original: string) => {
    const value = draft.trim();
    if (!value || value === original) {
      setEditing(null);
      return;
    }
    const done = await run(
      () => api.editTracker(hash, original, value),
      'URL d’annonce mise à jour',
      'Utilisez « Réannoncer » pour contacter le tracker immédiatement.',
    );
    if (done) setEditing(null);
  };

  const add = async () => {
    const urls = newUrls
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (urls.length === 0) return;
    const done = await run(
      () => api.addTrackers(hash, urls),
      urls.length > 1 ? `${urls.length} trackers ajoutés` : 'Tracker ajouté',
    );
    if (done) {
      setAdding(false);
      setNewUrls('');
    }
  };

  const remove = async (url: string) => {
    const { confirmed } = await confirm({
      title: 'Retirer ce tracker ?',
      message: `${maskTrackerUrl(url)} ne sera plus contacté pour ce torrent.`,
      confirmLabel: 'Retirer',
      danger: true,
    });
    if (confirmed) await run(() => api.removeTrackers(hash, [url]), 'Tracker retiré');
  };

  // Échap annule l'édition sans fermer le panneau latéral.
  const cancelOnEscape = (event: KeyboardEvent, cancel: () => void) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    cancel();
  };

  if (isLoading) {
    return (
      <div className="space-y-2">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-14 w-full" />
        ))}
      </div>
    );
  }

  const trackers = data?.trackers ?? [];
  const real = trackers.filter((t) => !isPseudo(t.url));
  const pseudo = trackers.filter((t) => isPseudo(t.url));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-3">
          {plural(real.length, 'tracker')}
          {torrent.isPrivate && ' · torrent privé'}
        </p>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="ghost"
            icon={<Megaphone className="size-4" />}
            disabled={busy}
            onClick={() => run(() => api.torrentAction([hash], 'reannounce'), 'Annonce envoyée aux trackers')}
          >
            Réannoncer
          </Button>
          <Button
            size="sm"
            icon={<Plus className="size-4" />}
            disabled={adding}
            onClick={() => {
              setAdding(true);
              setError(null);
            }}
          >
            Ajouter
          </Button>
        </div>
      </div>

      {error && <Banner tone="critical">{error}</Banner>}

      {adding && (
        <div className="space-y-3 rounded-xl border border-line bg-surface-2/40 p-4">
          {torrent.isPrivate && (
            <p className="text-[13px] text-ink-2">
              Torrent privé : n’ajoutez que les URL d’annonce fournies par votre tracker.
            </p>
          )}
          <Textarea
            value={newUrls}
            onChange={(e) => setNewUrls(e.target.value)}
            onKeyDown={(e) => cancelOnEscape(e, () => setAdding(false))}
            placeholder={'https://tracker.exemple.org/announce\nudp://tracker.exemple.org:6969/announce'}
            className="min-h-24 font-mono text-[13px]"
            spellCheck={false}
            autoFocus
            aria-label="URL des trackers à ajouter, une par ligne"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-ink-3">Une URL par ligne · http, https, udp ou wss</p>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => setAdding(false)} disabled={busy}>
                Annuler
              </Button>
              <Button size="sm" variant="primary" onClick={add} loading={busy} disabled={!newUrls.trim()}>
                Ajouter
              </Button>
            </div>
          </div>
        </div>
      )}

      {real.length === 0 ? (
        <EmptyState
          className="py-8"
          icon={<RadioTower />}
          title="Aucun tracker"
          description={
            torrent.isPrivate
              ? 'Un torrent privé a besoin de son tracker pour trouver des pairs.'
              : 'Ce torrent trouve ses pairs grâce au DHT et à l’échange de pairs.'
          }
        />
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line">
          {real.map((tracker) => {
            const status = TRACKER_STATUS[tracker.status] ?? TRACKER_STATUS[1]!;
            if (editing === tracker.url) {
              return (
                <li key={tracker.url} className="bg-surface-2/40 px-4 py-3">
                  <form
                    className="space-y-2.5"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void saveEdit(tracker.url);
                    }}
                  >
                    <label className="block text-xs font-medium text-ink-2" htmlFor={`edit-${tracker.url}`}>
                      Nouvelle URL d’annonce
                    </label>
                    <Input
                      id={`edit-${tracker.url}`}
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => cancelOnEscape(e, () => setEditing(null))}
                      className="font-mono text-[13px]"
                      spellCheck={false}
                      autoComplete="off"
                      autoFocus
                    />
                    <div className="flex justify-end gap-2">
                      <Button size="sm" variant="ghost" onClick={() => setEditing(null)} disabled={busy}>
                        Annuler
                      </Button>
                      <Button size="sm" variant="primary" type="submit" loading={busy}>
                        Enregistrer
                      </Button>
                    </div>
                  </form>
                </li>
              );
            }
            return (
              <li key={tracker.url} className="px-4 py-3">
                <div className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate font-mono text-[13px] text-ink">
                    {maskTrackerUrl(tracker.url)}
                  </span>
                  <Badge tone={status.tone}>{status.label}</Badge>
                  <IconButton label="Modifier l’URL d’annonce" size="sm" onClick={() => startEdit(tracker.url)}>
                    <Pencil className="size-4" />
                  </IconButton>
                  <IconButton label="Retirer ce tracker" size="sm" tone="danger" onClick={() => remove(tracker.url)}>
                    <Trash2 className="size-4" />
                  </IconButton>
                </div>
                <div className="mt-1 flex flex-wrap gap-x-4 text-xs tabular-nums text-ink-3">
                  <span>Seeds {tracker.seeds >= 0 ? tracker.seeds : '—'}</span>
                  <span>Leechers {tracker.leeches >= 0 ? tracker.leeches : '—'}</span>
                  <span>Pairs {tracker.peers >= 0 ? tracker.peers : '—'}</span>
                  {tracker.downloaded >= 0 && <span>Téléchargé {tracker.downloaded}×</span>}
                </div>
                {tracker.message && <p className="mt-1 break-words text-xs text-ink-3">{tracker.message}</p>}
              </li>
            );
          })}
        </ul>
      )}

      {pseudo.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-3">
          <span>Sans tracker :</span>
          {pseudo.map((t) => {
            const status = TRACKER_STATUS[t.status] ?? TRACKER_STATUS[1]!;
            return (
              <Badge key={t.url} tone={status.tone === 'good' ? 'good' : 'neutral'}>
                {pseudoLabel(t.url)} · {status.label}
              </Badge>
            );
          })}
        </div>
      )}
    </div>
  );
}
