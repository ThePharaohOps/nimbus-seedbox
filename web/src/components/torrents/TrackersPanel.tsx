import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Megaphone, Pencil, Plus, RadioTower, Trash2 } from 'lucide-react';
import { useState, type KeyboardEvent } from 'react';
import { ApiError, api } from '../../lib/api.ts';
import { maskTrackerUrl } from '../../lib/format.ts';
import { defineMessages, useMessages } from '../../lib/i18n.tsx';
import { commonMessages } from '../../lib/messages.ts';
import { queryKeys } from '../../lib/queries.ts';
import type { Torrent } from '../../lib/types.ts';
import { Button, IconButton } from '../ui/button.tsx';
import { useConfirm } from '../ui/confirm.tsx';
import { Badge, Banner, EmptyState, Skeleton } from '../ui/feedback.tsx';
import { Input, Textarea } from '../ui/form.tsx';
import { useToast } from '../ui/toast.tsx';

const TRACKER_STATUS: Record<number, { tone: 'neutral' | 'good' | 'brand' | 'critical' }> = {
  0: { tone: 'neutral' },
  1: { tone: 'neutral' },
  2: { tone: 'good' },
  3: { tone: 'brand' },
  4: { tone: 'critical' },
};

const messages = defineMessages({
  fr: {
    status: { 0: 'Désactivé', 1: 'Non contacté', 2: 'Fonctionnel', 3: 'Mise à jour…', 4: 'Erreur' } as Record<
      number,
      string
    >,
    actionFailed: 'Action impossible',
    urlUpdated: 'URL d’annonce mise à jour',
    urlUpdatedHint: 'Utilisez « Réannoncer » pour contacter le tracker immédiatement.',
    added: (n: number) => (n > 1 ? `${n} trackers ajoutés` : 'Tracker ajouté'),
    removeTitle: 'Retirer ce tracker ?',
    removeText: (url: string) => `${url} ne sera plus contacté pour ce torrent.`,
    remove: 'Retirer',
    removed: 'Tracker retiré',
    count: (n: number) => `${n} tracker${n > 1 ? 's' : ''}`,
    privateTorrent: ' · torrent privé',
    announced: 'Annonce envoyée aux trackers',
    reannounce: 'Réannoncer',
    add: 'Ajouter',
    privateHint: 'Torrent privé : n’ajoutez que les URL d’annonce fournies par votre tracker.',
    placeholder: 'https://tracker.exemple.org/announce\nudp://tracker.exemple.org:6969/announce',
    urlsLabel: 'URL des trackers à ajouter, une par ligne',
    urlsHint: 'Une URL par ligne · http, https, udp ou wss',
    noTrackers: 'Aucun tracker',
    noTrackersPrivate: 'Un torrent privé a besoin de son tracker pour trouver des pairs.',
    noTrackersPublic: 'Ce torrent trouve ses pairs grâce au DHT et à l’échange de pairs.',
    newUrl: 'Nouvelle URL d’annonce',
    editUrl: 'Modifier l’URL d’annonce',
    removeTracker: 'Retirer ce tracker',
    seeds: 'Seeds',
    leechers: 'Leechers',
    peers: 'Pairs',
    downloaded: (n: number) => `Téléchargé ${n}×`,
    trackerless: 'Sans tracker :',
  },
  en: {
    status: { 0: 'Disabled', 1: 'Not contacted', 2: 'Working', 3: 'Updating…', 4: 'Error' },
    actionFailed: 'Action failed',
    urlUpdated: 'Announce URL updated',
    urlUpdatedHint: 'Use “Reannounce” to contact the tracker right away.',
    added: (n: number) => (n === 1 ? 'Tracker added' : `${n} trackers added`),
    removeTitle: 'Remove this tracker?',
    removeText: (url: string) => `${url} will no longer be contacted for this torrent.`,
    remove: 'Remove',
    removed: 'Tracker removed',
    count: (n: number) => `${n} tracker${n === 1 ? '' : 's'}`,
    privateTorrent: ' · private torrent',
    announced: 'Announce sent to trackers',
    reannounce: 'Reannounce',
    add: 'Add',
    privateHint: 'Private torrent: only add the announce URLs provided by your tracker.',
    placeholder: 'https://tracker.example.org/announce\nudp://tracker.example.org:6969/announce',
    urlsLabel: 'Tracker URLs to add, one per line',
    urlsHint: 'One URL per line · http, https, udp or wss',
    noTrackers: 'No trackers',
    noTrackersPrivate: 'A private torrent needs its tracker to find peers.',
    noTrackersPublic: 'This torrent finds its peers through DHT and peer exchange.',
    newUrl: 'New announce URL',
    editUrl: 'Edit announce URL',
    removeTracker: 'Remove this tracker',
    seeds: 'Seeds',
    leechers: 'Leechers',
    peers: 'Peers',
    downloaded: (n: number) => `Downloaded ${n}×`,
    trackerless: 'Trackerless:',
  },
});

const isPseudo = (url: string) => url.startsWith('** [');
const pseudoLabel = (url: string) => url.replace(/\*\*\s?\[|\]\s?\*\*/g, '').trim();

/** Onglet « Trackers » : consultation, ajout, modification de l'URL d'annonce, retrait. */
export function TrackersPanel({ torrent }: { torrent: Torrent }) {
  const hash = torrent.hash;
  const key = [...queryKeys.torrent(hash), 'trackers'];
  const queryClient = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const m = useMessages(messages);
  const c = useMessages(commonMessages);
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
      setError(err instanceof ApiError ? err.message : m.actionFailed);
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
    const done = await run(() => api.editTracker(hash, original, value), m.urlUpdated, m.urlUpdatedHint);
    if (done) setEditing(null);
  };

  const add = async () => {
    const urls = newUrls
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (urls.length === 0) return;
    const done = await run(() => api.addTrackers(hash, urls), m.added(urls.length));
    if (done) {
      setAdding(false);
      setNewUrls('');
    }
  };

  const remove = async (url: string) => {
    const { confirmed } = await confirm({
      title: m.removeTitle,
      message: m.removeText(maskTrackerUrl(url)),
      confirmLabel: m.remove,
      danger: true,
    });
    if (confirmed) await run(() => api.removeTrackers(hash, [url]), m.removed);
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
          {m.count(real.length)}
          {torrent.isPrivate && m.privateTorrent}
        </p>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="ghost"
            icon={<Megaphone className="size-4" />}
            disabled={busy}
            onClick={() => run(() => api.torrentAction([hash], 'reannounce'), m.announced)}
          >
            {m.reannounce}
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
            {m.add}
          </Button>
        </div>
      </div>

      {error && <Banner tone="critical">{error}</Banner>}

      {adding && (
        <div className="space-y-3 rounded-xl border border-line bg-surface-2/40 p-4">
          {torrent.isPrivate && <p className="text-[13px] text-ink-2">{m.privateHint}</p>}
          <Textarea
            value={newUrls}
            onChange={(e) => setNewUrls(e.target.value)}
            onKeyDown={(e) => cancelOnEscape(e, () => setAdding(false))}
            placeholder={m.placeholder}
            className="min-h-24 font-mono text-[13px]"
            spellCheck={false}
            autoFocus
            aria-label={m.urlsLabel}
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-ink-3">{m.urlsHint}</p>
            <div className="flex gap-2">
              <Button size="sm" variant="ghost" onClick={() => setAdding(false)} disabled={busy}>
                {c.cancel}
              </Button>
              <Button size="sm" variant="primary" onClick={add} loading={busy} disabled={!newUrls.trim()}>
                {m.add}
              </Button>
            </div>
          </div>
        </div>
      )}

      {real.length === 0 ? (
        <EmptyState
          className="py-8"
          icon={<RadioTower />}
          title={m.noTrackers}
          description={torrent.isPrivate ? m.noTrackersPrivate : m.noTrackersPublic}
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
                      {m.newUrl}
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
                        {c.cancel}
                      </Button>
                      <Button size="sm" variant="primary" type="submit" loading={busy}>
                        {c.save}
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
                  <Badge tone={status.tone}>{m.status[tracker.status] ?? m.status[1]}</Badge>
                  <IconButton label={m.editUrl} size="sm" onClick={() => startEdit(tracker.url)}>
                    <Pencil className="size-4" />
                  </IconButton>
                  <IconButton label={m.removeTracker} size="sm" tone="danger" onClick={() => remove(tracker.url)}>
                    <Trash2 className="size-4" />
                  </IconButton>
                </div>
                <div className="mt-1 flex flex-wrap gap-x-4 text-xs tabular-nums text-ink-3">
                  <span>
                    {m.seeds} {tracker.seeds >= 0 ? tracker.seeds : '—'}
                  </span>
                  <span>
                    {m.leechers} {tracker.leeches >= 0 ? tracker.leeches : '—'}
                  </span>
                  <span>
                    {m.peers} {tracker.peers >= 0 ? tracker.peers : '—'}
                  </span>
                  {tracker.downloaded >= 0 && <span>{m.downloaded(tracker.downloaded)}</span>}
                </div>
                {tracker.message && <p className="mt-1 break-words text-xs text-ink-3">{tracker.message}</p>}
              </li>
            );
          })}
        </ul>
      )}

      {pseudo.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-3">
          <span>{m.trackerless}</span>
          {pseudo.map((t) => {
            const status = TRACKER_STATUS[t.status] ?? TRACKER_STATUS[1]!;
            return (
              <Badge key={t.url} tone={status.tone === 'good' ? 'good' : 'neutral'}>
                {pseudoLabel(t.url)} · {m.status[t.status] ?? m.status[1]}
              </Badge>
            );
          })}
        </div>
      )}
    </div>
  );
}
