import { useQuery, type QueryClient } from '@tanstack/react-query';
import { ApiError, api } from './api.ts';
import type { SpeedSample, User } from './types.ts';

export const queryKeys = {
  meta: ['meta'] as const,
  me: ['me'] as const,
  stats: ['stats'] as const,
  torrents: ['torrents'] as const,
  torrent: (hash: string) => ['torrent', hash] as const,
  files: (path: string, hidden: boolean) => ['files', path, hidden] as const,
  storage: ['files', 'storage'] as const,
  extractions: ['extractions'] as const,
  extractionSettings: ['settings', 'extraction'] as const,
  mediaInfo: (path: string) => ['media', 'info', path] as const,
  unfinished: ['media', 'unfinished'] as const,
  mediaLibrary: ['settings', 'mediaLibrary'] as const,
  invitations: ['invitations'] as const,
  shares: ['shares'] as const,
  users: ['users'] as const,
  sessions: ['sessions'] as const,
  passkeys: ['passkeys'] as const,
  apiTokens: ['apiTokens'] as const,
  settings: ['settings', 'torrent'] as const,
  notifications: ['settings', 'notifications'] as const,
  updates: ['settings', 'updates'] as const,
  backups: ['settings', 'backups'] as const,
  rss: ['rss'] as const,
  seeding: ['seeding'] as const,
  seedingPreview: (criteria: object) => ['seeding', 'preview', criteria] as const,
  push: ['push'] as const,
  pushDevice: ['push', 'device'] as const,
  cloud: ['cloud'] as const,
  cloudUploads: ['cloud', 'uploads'] as const,
  cloudSettings: ['cloud', 'settings'] as const,
  audit: (action: string) => ['audit', action] as const,
};

export function useMeta() {
  return useQuery({ queryKey: queryKeys.meta, queryFn: api.meta, staleTime: Infinity, retry: 1 });
}

export function useMe() {
  return useQuery({
    queryKey: queryKeys.me,
    queryFn: async () => {
      try {
        return await api.me();
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: 60_000,
    retry: false,
  });
}

// L'historique des débits est récupéré de façon incrémentale (`since`) puis cumulé ici,
// pour ne transférer que les nouveaux points à chaque rafraîchissement.
const HISTORY_WINDOW_MS = 15 * 60_000;
let history: SpeedSample[] = [];

export function resetStatsHistory(): void {
  history = [];
}

/** Nouvelle connexion : rien ne reste du compte précédent. */
export function openSession(queryClient: QueryClient, user: User): void {
  resetStatsHistory();
  queryClient.clear();
  queryClient.setQueryData(queryKeys.me, { user, recoveryCodesRemaining: null });
  void queryClient.invalidateQueries({ queryKey: queryKeys.me });
}

function mergeHistory(previous: SpeedSample[], incoming: SpeedSample[]): SpeedSample[] {
  if (incoming.length === 0) return previous;
  const lastT = previous.at(-1)?.t ?? 0;
  const merged = previous.concat(incoming.filter((s) => s.t > lastT));
  const cutoff = (merged.at(-1)?.t ?? 0) - HISTORY_WINDOW_MS;
  const first = merged.findIndex((s) => s.t >= cutoff);
  return first > 0 ? merged.slice(first) : merged;
}

export function useStats() {
  return useQuery({
    queryKey: queryKeys.stats,
    queryFn: async () => {
      const data = await api.stats(history.at(-1)?.t ?? 0);
      history = mergeHistory(history, data.history);
      return { ...data, history };
    },
    refetchInterval: 2000,
  });
}

export function useTorrents() {
  return useQuery({ queryKey: queryKeys.torrents, queryFn: api.torrents, refetchInterval: 2000 });
}
