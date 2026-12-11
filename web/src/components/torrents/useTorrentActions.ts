import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { ApiError, api } from '../../lib/api.ts';
import { defineMessages, useMessages } from '../../lib/i18n.tsx';
import { queryKeys } from '../../lib/queries.ts';
import type { Torrent } from '../../lib/types.ts';
import { useConfirm } from '../ui/confirm.tsx';
import { useToast } from '../ui/toast.tsx';

type Action = 'start' | 'stop' | 'recheck' | 'reannounce';

const messages = defineMessages({
  fr: {
    done: {
      start: (n: number) => (n > 1 ? `${n} torrents démarrés` : 'Torrent démarré'),
      stop: (n: number) => (n > 1 ? `${n} torrents mis en pause` : 'Torrent mis en pause'),
      recheck: (n: number) => (n > 1 ? `Vérification de ${n} torrents lancée` : 'Vérification lancée'),
      reannounce: (_n: number) => 'Annonce envoyée aux trackers',
    } satisfies Record<Action, (n: number) => string>,
    actionFailed: 'Action impossible',
    deleteOne: 'Supprimer ce torrent ?',
    deleteMany: (n: number) => `Supprimer ${n} torrents ?`,
    deleteOneText: (name: string) => `« ${name} » sera retiré de la liste.`,
    deleteManyText: 'Les torrents sélectionnés seront retirés de la liste.',
    delete: 'Supprimer',
    deleteFiles: 'Supprimer aussi les fichiers téléchargés',
    deletedOne: 'Torrent supprimé',
    deletedMany: (n: number) => `${n} torrents supprimés`,
    filesErased: 'Les fichiers ont été effacés.',
    deleteFailed: 'Suppression impossible',
    cloudQueued: (n: number) => (n > 1 ? `${n} envois vers le cloud programmés` : 'Envoi vers le cloud programmé'),
    cloudHint: 'Suivi dans Paramètres › Cloud.',
    cloudFailed: 'Envoi vers le cloud impossible',
  },
  en: {
    done: {
      start: (n: number) => (n === 1 ? 'Torrent started' : `${n} torrents started`),
      stop: (n: number) => (n === 1 ? 'Torrent paused' : `${n} torrents paused`),
      recheck: (n: number) => (n === 1 ? 'Recheck started' : `Recheck started for ${n} torrents`),
      reannounce: (_n: number) => 'Announce sent to trackers',
    },
    actionFailed: 'Action failed',
    deleteOne: 'Delete this torrent?',
    deleteMany: (n: number) => `Delete ${n} torrents?`,
    deleteOneText: (name: string) => `“${name}” will be removed from the list.`,
    deleteManyText: 'The selected torrents will be removed from the list.',
    delete: 'Delete',
    deleteFiles: 'Also delete the downloaded files',
    deletedOne: 'Torrent deleted',
    deletedMany: (n: number) => `${n} torrents deleted`,
    filesErased: 'The files have been erased.',
    deleteFailed: 'Could not delete',
    cloudQueued: (n: number) => (n === 1 ? 'Cloud upload queued' : `${n} cloud uploads queued`),
    cloudHint: 'Track it in Settings › Cloud.',
    cloudFailed: 'Could not upload to the cloud',
  },
});

export function useTorrentActions() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const t = useMessages(messages);
  const { data: cloud } = useQuery({ queryKey: queryKeys.cloud, queryFn: api.cloud, staleTime: 60_000 });

  const refresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: queryKeys.torrents });
    void queryClient.invalidateQueries({ queryKey: queryKeys.stats });
  }, [queryClient]);

  const run = useCallback(
    async (torrents: Torrent[], action: Action) => {
      if (torrents.length === 0) return;
      try {
        await api.torrentAction(
          torrents.map((t) => t.hash),
          action,
        );
        toast.success(t.done[action](torrents.length));
        refresh();
      } catch (error) {
        toast.error(t.actionFailed, error instanceof ApiError ? error.message : undefined);
      }
    },
    [refresh, toast, t],
  );

  const remove = useCallback(
    async (torrents: Torrent[]): Promise<boolean> => {
      if (torrents.length === 0) return false;
      const single = torrents.length === 1 ? torrents[0] : undefined;
      const { confirmed, checked } = await confirm({
        title: single ? t.deleteOne : t.deleteMany(torrents.length),
        message: single ? t.deleteOneText(single.name) : t.deleteManyText,
        confirmLabel: t.delete,
        danger: true,
        checkbox: { label: t.deleteFiles },
      });
      if (!confirmed) return false;
      try {
        await api.torrentAction(
          torrents.map((t) => t.hash),
          'delete',
          checked,
        );
        toast.success(single ? t.deletedOne : t.deletedMany(torrents.length), checked ? t.filesErased : undefined);
        refresh();
        return true;
      } catch (error) {
        toast.error(t.deleteFailed, error instanceof ApiError ? error.message : undefined);
        return false;
      }
    },
    [confirm, refresh, toast, t],
  );

  const toCloud = useCallback(
    async (torrents: Torrent[]) => {
      let queued = 0;
      try {
        for (const torrent of torrents) {
          await api.uploadToCloud(torrent.hash);
          queued += 1;
        }
        toast.success(t.cloudQueued(queued), t.cloudHint);
      } catch (error) {
        toast.error(t.cloudFailed, error instanceof ApiError ? error.message : undefined);
      }
      if (queued > 0) void queryClient.invalidateQueries({ queryKey: queryKeys.cloudUploads });
    },
    [queryClient, toast, t],
  );

  return useMemo(
    () => ({
      start: (t: Torrent[]) => run(t, 'start'),
      stop: (t: Torrent[]) => run(t, 'stop'),
      recheck: (t: Torrent[]) => run(t, 'recheck'),
      reannounce: (t: Torrent[]) => run(t, 'reannounce'),
      remove,
      /** Envoi vers le cloud, null tant que l'administrateur ne l'a pas configuré. */
      toCloud: cloud?.configured ? toCloud : null,
    }),
    [run, remove, toCloud, cloud?.configured],
  );
}
