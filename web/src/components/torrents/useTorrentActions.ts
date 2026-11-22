import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { ApiError, api } from '../../lib/api.ts';
import { queryKeys } from '../../lib/queries.ts';
import type { Torrent } from '../../lib/types.ts';
import { useConfirm } from '../ui/confirm.tsx';
import { useToast } from '../ui/toast.tsx';

type Action = 'start' | 'stop' | 'recheck' | 'reannounce';

const messages: Record<Action, (n: number) => string> = {
  start: (n) => (n > 1 ? `${n} torrents démarrés` : 'Torrent démarré'),
  stop: (n) => (n > 1 ? `${n} torrents mis en pause` : 'Torrent mis en pause'),
  recheck: (n) => (n > 1 ? `Vérification de ${n} torrents lancée` : 'Vérification lancée'),
  reannounce: () => 'Annonce envoyée aux trackers',
};

export function useTorrentActions() {
  const queryClient = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();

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
        toast.success(messages[action](torrents.length));
        refresh();
      } catch (error) {
        toast.error('Action impossible', error instanceof ApiError ? error.message : undefined);
      }
    },
    [refresh, toast],
  );

  const remove = useCallback(
    async (torrents: Torrent[]): Promise<boolean> => {
      if (torrents.length === 0) return false;
      const single = torrents.length === 1 ? torrents[0] : undefined;
      const { confirmed, checked } = await confirm({
        title: single ? 'Supprimer ce torrent ?' : `Supprimer ${torrents.length} torrents ?`,
        message: single
          ? `« ${single.name} » sera retiré de la liste.`
          : 'Les torrents sélectionnés seront retirés de la liste.',
        confirmLabel: 'Supprimer',
        danger: true,
        checkbox: { label: 'Supprimer aussi les fichiers téléchargés' },
      });
      if (!confirmed) return false;
      try {
        await api.torrentAction(
          torrents.map((t) => t.hash),
          'delete',
          checked,
        );
        toast.success(
          single ? 'Torrent supprimé' : `${torrents.length} torrents supprimés`,
          checked ? 'Les fichiers ont été effacés.' : undefined,
        );
        refresh();
        return true;
      } catch (error) {
        toast.error('Suppression impossible', error instanceof ApiError ? error.message : undefined);
        return false;
      }
    },
    [confirm, refresh, toast],
  );

  return useMemo(
    () => ({
      start: (t: Torrent[]) => run(t, 'start'),
      stop: (t: Torrent[]) => run(t, 'stop'),
      recheck: (t: Torrent[]) => run(t, 'recheck'),
      reannounce: (t: Torrent[]) => run(t, 'reannounce'),
      remove,
    }),
    [run, remove],
  );
}
