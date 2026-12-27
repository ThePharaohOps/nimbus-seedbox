import { Check } from 'lucide-react';
import { formatClock } from '../../lib/format.ts';
import { defineMessages, useMessages } from '../../lib/i18n.tsx';
import type { PlaybackProgress } from '../../lib/types.ts';
import { Badge, Meter } from '../ui/feedback.tsx';

const messages = defineMessages({
  fr: { watched: 'Vu', left: (time: string) => `reste ${time}`, progress: 'Avancement de la lecture' },
  en: { watched: 'Watched', left: (time: string) => `${time} left`, progress: 'Playback progress' },
});

export function WatchedBadge() {
  const t = useMessages(messages);
  return (
    <Badge tone="good" icon={<Check className="size-3" />}>
      {t.watched}
    </Badge>
  );
}

/** Barre d'avancement d'une lecture commencée, avec le temps restant. */
export function WatchProgress({ progress, className }: { progress: PlaybackProgress; className?: string }) {
  const t = useMessages(messages);
  return (
    <span className={className}>
      <span className="flex items-center gap-2">
        <Meter
          value={progress.duration ? progress.position / progress.duration : 0}
          tone="brand"
          size="xs"
          label={t.progress}
        />
        {progress.duration > 0 && (
          <span className="shrink-0 text-xs tabular-nums text-ink-3">
            {t.left(formatClock(progress.duration - progress.position))}
          </span>
        )}
      </span>
    </span>
  );
}
