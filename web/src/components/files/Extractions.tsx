import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleAlert, CircleCheck, FileArchive } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../../lib/api.ts';
import { defineMessages, useMessages } from '../../lib/i18n.tsx';
import { queryKeys } from '../../lib/queries.ts';
import type { Extraction } from '../../lib/types.ts';
import { Meter } from '../ui/feedback.tsx';

const messages = defineMessages({
  fr: {
    queued: 'En attente d’extraction',
    running: (percent: number) => `Extraction en cours : ${percent} %`,
    done: (name: string) => `Extrait : ${name}`,
  },
  en: {
    queued: 'Waiting to be extracted',
    running: (percent: number) => `Extracting: ${percent}%`,
    done: (name: string) => `Extracted: ${name}`,
  },
});

const isActive = ({ state }: Extraction) => state === 'queued' || state === 'running';
const baseName = (path: string) => path.split('/').at(-1)!;

/** Extractions en cours, et celles qui se sont terminées depuis l'ouverture de la page. */
export function Extractions() {
  const t = useMessages(messages);
  const queryClient = useQueryClient();
  const [openedAt] = useState(Date.now);
  const { data } = useQuery({
    queryKey: queryKeys.extractions,
    queryFn: api.extractions,
    refetchInterval: (query) => (query.state.data?.extractions.some(isActive) ? 1_500 : 30_000),
  });
  const shown = (data?.extractions ?? []).filter((item) => isActive(item) || (item.finishedAt ?? 0) > openedAt);
  const finished = shown.filter((item) => !isActive(item)).length;

  // Une extraction vient de se terminer : ses fichiers sont là.
  useEffect(() => {
    if (finished > 0) void queryClient.invalidateQueries({ queryKey: ['files'] });
  }, [finished, queryClient]);

  if (shown.length === 0) return null;
  return (
    <ul className="card mb-4 divide-y divide-line" aria-live="polite">
      {shown.map((item) => (
        <li key={item.id} className="flex items-center gap-3 px-5 py-3">
          {item.state === 'done' ? (
            <CircleCheck className="size-5 shrink-0 text-good" aria-hidden />
          ) : item.state === 'failed' ? (
            <CircleAlert className="size-5 shrink-0 text-critical" aria-hidden />
          ) : (
            <FileArchive className="size-5 shrink-0 text-ink-3" aria-hidden />
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-ink" title={item.source}>
              {baseName(item.source)}
            </p>
            <p className={item.state === 'failed' ? 'text-xs text-critical-ink' : 'truncate text-xs text-ink-3'}>
              {item.state === 'failed'
                ? item.error
                : item.state === 'done'
                  ? t.done(baseName(item.destination ?? ''))
                  : item.state === 'running'
                    ? t.running(item.progress)
                    : t.queued}
            </p>
            {item.state === 'running' && (
              <Meter value={item.progress / 100} tone="brand" live size="xs" className="mt-2" label={item.source} />
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
