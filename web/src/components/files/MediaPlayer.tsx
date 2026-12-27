import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AudioLines, Music, RotateCcw } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { api, fileUrl } from '../../lib/api.ts';
import { conversionSupported, playConverted, playsDirectly } from '../../lib/converted-playback.ts';
import { formatClock } from '../../lib/format.ts';
import { defineMessages, getLocale, useMessages } from '../../lib/i18n.tsx';
import { queryKeys, useMeta } from '../../lib/queries.ts';
import type { AudioTrack, FileEntry } from '../../lib/types.ts';
import { Spinner } from '../ui/feedback.tsx';

const messages = defineMessages({
  fr: {
    resumed: (time: string) => `Reprise à ${time}`,
    restart: 'Reprendre du début',
    audioTrack: 'Piste audio',
    track: (n: number) => `Piste ${n}`,
    converted: 'Converti à la volée pour votre navigateur',
  },
  en: {
    resumed: (time: string) => `Resumed at ${time}`,
    restart: 'Start over',
    audioTrack: 'Audio track',
    track: (n: number) => `Track ${n}`,
    converted: 'Converted on the fly for your browser',
  },
});

/** Intervalle entre deux enregistrements de la position. */
const SAVE_EVERY_MS = 10_000;
/** Une chanson ne se reprend pas ; un livre audio ou une émission, si. */
const MIN_AUDIO_DURATION_S = 600;

/** Enregistre la position de lecture, au fil de l'eau et à la fermeture. */
function useSavedPosition(entry: FileEntry) {
  const queryClient = useQueryClient();
  const position = useRef(entry.progress?.position ?? 0);
  const duration = useRef(0);
  const unsaved = useRef(false);
  const savedAt = useRef(0);

  const save = useCallback(async () => {
    if (!unsaved.current) return;
    unsaved.current = false;
    savedAt.current = Date.now();
    await api.saveProgress(entry.path, position.current, duration.current).catch(() => undefined);
  }, [entry.path]);

  /** Position atteinte pendant la lecture. */
  const track = useCallback(
    (time: number, total: number) => {
      position.current = time;
      duration.current = total;
      unsaved.current = entry.kind === 'video' || total >= MIN_AUDIO_DURATION_S;
      if (Date.now() - savedAt.current > SAVE_EVERY_MS) void save();
    },
    [entry.kind, save],
  );

  useEffect(() => {
    const onHide = () => void save();
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      void save().then(() => {
        void queryClient.invalidateQueries({ queryKey: ['files'] });
        void queryClient.invalidateQueries({ queryKey: queryKeys.unfinished });
      });
    };
  }, [save, queryClient]);

  return { position, track, save };
}

/** « Français · VFF · 5.1 » */
function trackLabel(track: AudioTrack, fallback: string): string {
  let language = track.language;
  try {
    language = language && (new Intl.DisplayNames(getLocale(), { type: 'language' }).of(language) ?? language);
  } catch {
    /* code de langue inconnu : affiché tel quel */
  }
  const channels = track.channels > 2 ? `${track.channels - 1}.1` : null;
  return [language, track.title, channels].filter(Boolean).join(' · ') || fallback;
}

/**
 * Lecteur vidéo et audio. Le fichier est lu tel quel quand le navigateur sait le faire ; sinon, ou
 * pour une autre piste audio que la première, le serveur le convertit à la volée.
 */
export function MediaPlayer({
  entry,
  children,
  onFailed,
}: {
  entry: FileEntry;
  /** Sous-titres (<track>). */
  children?: ReactNode;
  onFailed: (reason?: string) => void;
}) {
  const t = useMessages(messages);
  const { data: meta, isPending: metaPending } = useMeta();
  const convertible = Boolean(meta?.mediaConversion) && conversionSupported();
  const { data, isLoading } = useQuery({
    queryKey: queryKeys.mediaInfo(entry.path),
    queryFn: () => api.mediaInfo(entry.path),
    enabled: convertible,
    retry: false,
    staleTime: Infinity,
  });
  const info = data?.info;
  const [directFailed, setDirectFailed] = useState(false);
  const [audio, setAudio] = useState<number | null>(null);
  const [resumedAt, setResumedAt] = useState(entry.progress?.position ?? 0);
  const media = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const { position, track, save } = useSavedPosition(entry);

  const isVideo = entry.kind === 'video';
  const waiting = metaPending || isLoading;
  const converted = info !== undefined && (directFailed || audio !== null || (isVideo && !playsDirectly(info)));

  const failed = useRef(onFailed);
  useEffect(() => {
    failed.current = onFailed;
  }, [onFailed]);

  useEffect(() => {
    const element = media.current;
    if (!element || waiting) return;
    const start = position.current;
    if (converted && info) {
      return playConverted(element, {
        path: entry.path,
        info,
        audio,
        start,
        onError: (reason) => failed.current(reason),
      });
    }
    const resume = () => {
      if (start > 0 && start < element.duration) element.currentTime = start;
    };
    element.addEventListener('loadedmetadata', resume, { once: true });
    element.src = fileUrl.stream(entry.path);
    return () => {
      element.removeEventListener('loadedmetadata', resume);
      element.removeAttribute('src');
      element.load();
    };
  }, [entry.path, waiting, converted, info, audio, position]);

  if (waiting) {
    return (
      <div className="flex h-64 items-center justify-center">
        <Spinner className="text-white/60" />
      </div>
    );
  }

  const events = {
    ref: media,
    controls: true,
    autoPlay: true,
    onTimeUpdate: () => {
      const { currentTime, duration, seeking } = media.current!;
      if (!seeking && currentTime > 0) track(currentTime, Number.isFinite(duration) ? duration : (info?.duration ?? 0));
    },
    onPause: () => void save(),
    onError: () => {
      // Une source retirée (fermeture, changement de piste) n'est pas une erreur de lecture.
      if (!media.current?.getAttribute('src')) return;
      if (!converted && info) setDirectFailed(true);
      else onFailed();
    },
  };

  const tracks = info?.audio ?? [];
  return (
    <>
      {isVideo ? (
        <video {...events} className="max-h-[75dvh] w-full" playsInline preload="metadata">
          {children}
        </video>
      ) : (
        <div className="flex flex-col items-center gap-6 bg-gradient-to-br from-indigo-500/30 via-violet-500/20 to-cyan-400/20 px-6 py-10">
          <div className="flex size-24 items-center justify-center rounded-3xl bg-white/10 ring-1 ring-white/20 backdrop-blur">
            <Music className="size-10 text-white" />
          </div>
          <audio {...events} className="w-full" />
        </div>
      )}
      {(resumedAt > 0 || tracks.length > 1 || converted) && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-white/10 px-4 py-2.5 text-[13px] text-white/70">
          {resumedAt > 0 && (
            <span className="inline-flex items-center gap-2">
              {t.resumed(formatClock(resumedAt))}
              <button
                type="button"
                className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 font-medium text-white hover:bg-white/10"
                onClick={() => {
                  media.current!.currentTime = 0;
                  setResumedAt(0);
                }}
              >
                <RotateCcw className="size-3.5" /> {t.restart}
              </button>
            </span>
          )}
          {tracks.length > 1 && (
            <label className="inline-flex items-center gap-2">
              <AudioLines className="size-4" aria-hidden />
              <span className="sr-only">{t.audioTrack}</span>
              <select
                className="max-w-64 rounded-lg border border-white/15 bg-[#17181d] px-2 py-1 text-white"
                value={audio ?? tracks[0]!.index}
                onChange={(e) => {
                  const index = Number(e.target.value);
                  setAudio(index === tracks[0]!.index ? null : index);
                }}
              >
                {tracks.map((item, i) => (
                  <option key={item.index} value={item.index}>
                    {trackLabel(item, t.track(i + 1))}
                  </option>
                ))}
              </select>
            </label>
          )}
          {converted && <span className="ml-auto text-xs text-white/50">{t.converted}</span>}
        </div>
      )}
    </>
  );
}
