import { useQuery, useQueryClient } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { Link } from 'react-router';
import { api } from '../../lib/api.ts';
import { fileUrlInFolder } from '../../lib/file-links.ts';
import { defineMessages, useMessages } from '../../lib/i18n.tsx';
import { queryKeys } from '../../lib/queries.ts';
import { IconButton } from '../ui/button.tsx';
import { FileIcon } from './FileIcon.tsx';
import { WatchProgress } from './WatchProgress.tsx';

const messages = defineMessages({
  fr: { title: 'Continuer à regarder', forget: (name: string) => `Retirer ${name} de la liste` },
  en: { title: 'Continue watching', forget: (name: string) => `Remove ${name} from the list` },
});

/** Lectures commencées et non terminées ; rien n'est affiché s'il n'y en a pas. */
export function ContinueWatching() {
  const t = useMessages(messages);
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: queryKeys.unfinished, queryFn: api.unfinished });
  const entries = data?.entries ?? [];
  if (entries.length === 0) return null;

  const forget = async (path: string) => {
    await api.setWatched(path, false).catch(() => undefined);
    void queryClient.invalidateQueries({ queryKey: queryKeys.unfinished });
  };

  return (
    <section className="card mt-4 p-5 sm:p-6">
      <h2 className="mb-4 text-[15px] font-semibold text-ink">{t.title}</h2>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {entries.slice(0, 6).map((entry) => (
          <li key={entry.path} className="group relative">
            <Link
              to={fileUrlInFolder(entry.path, 'play')}
              title={entry.name}
              className="flex items-center gap-3 rounded-xl border border-line p-3 pr-11 transition-colors hover:border-line-strong hover:bg-surface-2/50"
            >
              <FileIcon kind={entry.kind} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-ink group-hover:text-brand-ink">
                  {entry.name}
                </span>
                <WatchProgress progress={entry} className="mt-1.5 block" />
              </span>
            </Link>
            <IconButton
              label={t.forget(entry.name)}
              size="sm"
              className="absolute right-2 top-1/2 -translate-y-1/2"
              onClick={() => void forget(entry.path)}
            >
              <X className="size-4" />
            </IconButton>
          </li>
        ))}
      </ul>
    </section>
  );
}
