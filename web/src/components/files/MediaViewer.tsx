import { ChevronLeft, ChevronRight, Download, Music, TriangleAlert, X } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { fileUrl } from '../../lib/api.ts';
import { formatBytes } from '../../lib/format.ts';
import { defineMessages, messagesFor, useMessages } from '../../lib/i18n.tsx';
import { commonMessages } from '../../lib/messages.ts';
import type { FileEntry } from '../../lib/types.ts';
import { IconButton, buttonClasses } from '../ui/button.tsx';
import { Spinner } from '../ui/feedback.tsx';

const messages = defineMessages({
  fr: {
    track: (n: number) => `Piste ${n}`,
    unreadable: 'Impossible de lire ce fichier.',
    truncated: '… aperçu limité au premier mégaoctet.',
    previewOf: (name: string) => `Aperçu de ${name}`,
    preview: 'Aperçu',
    unsupported: 'Votre navigateur ne sait pas lire ce format',
    unsupportedHint: 'Téléchargez le fichier pour l’ouvrir avec un lecteur comme VLC ou mpv.',
    previous: 'Image précédente',
    next: 'Image suivante',
  },
  en: {
    track: (n: number) => `Track ${n}`,
    unreadable: 'Unable to read this file.',
    truncated: '… preview limited to the first megabyte.',
    previewOf: (name: string) => `Preview of ${name}`,
    preview: 'Preview',
    unsupported: 'Your browser cannot play this format',
    unsupportedHint: 'Download the file to open it with a player such as VLC or mpv.',
    previous: 'Previous image',
    next: 'Next image',
  },
});

const baseName = (name: string) => name.replace(/\.[^.]+$/, '');

/** Sous-titres du même dossier associés à la vidéo (même nom de base, ou tous s'ils sont peu nombreux). */
function subtitleTracks(video: FileEntry, siblings: FileEntry[]) {
  const subs = siblings.filter((f) => /\.(srt|vtt)$/i.test(f.name));
  const base = baseName(video.name).toLowerCase();
  const matching = subs.filter((f) => f.name.toLowerCase().startsWith(base));
  const chosen = matching.length ? matching : subs.length <= 6 ? subs : [];
  return chosen.map((f, i) => {
    const tag = baseName(f.name)
      .slice(base.length)
      .replace(/^[._\s-]+/, '');
    const lang = /^([a-z]{2,3})\b/i.exec(tag)?.[1]?.toLowerCase();
    return {
      key: f.path,
      src: fileUrl.subtitle(f.path),
      label: tag || messagesFor(messages).track(i + 1),
      lang,
      isDefault: i === 0,
    };
  });
}

function TextPreview({ entry }: { entry: FileEntry }) {
  const m = useMessages(messages);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch(fileUrl.stream(entry.path), {
      headers: { Range: 'bytes=0-1048575' },
      signal: controller.signal,
      credentials: 'same-origin',
    })
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((buffer) => {
        let decoded = new TextDecoder('utf-8').decode(buffer);
        if (decoded.includes('�')) decoded = new TextDecoder('windows-1252').decode(buffer);
        setText(decoded);
      })
      .catch((e: Error) => e.name !== 'AbortError' && setError(true));
    return () => controller.abort();
  }, [entry.path]);
  if (error) return <p className="p-6 text-sm text-critical-ink">{m.unreadable}</p>;
  if (text === null)
    return (
      <div className="flex h-64 items-center justify-center">
        <Spinner />
      </div>
    );
  return (
    <pre className="max-h-[70dvh] overflow-auto whitespace-pre-wrap break-words p-6 font-mono text-[13px] leading-relaxed text-ink-2">
      {text}
      {entry.size > 1_048_576 && <span className="mt-4 block text-ink-3">{m.truncated}</span>}
    </pre>
  );
}

export function MediaViewer({
  entry,
  siblings,
  onClose,
  onNavigate,
}: {
  entry: FileEntry | null;
  siblings: FileEntry[];
  onClose: () => void;
  onNavigate: (entry: FileEntry) => void;
}) {
  const m = useMessages(messages);
  const c = useMessages(commonMessages);
  const ref = useRef<HTMLDialogElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (entry && !dialog.open) dialog.showModal();
    if (!entry && dialog.open) dialog.close();
    setFailed(false);
  }, [entry]);

  const images = siblings.filter((f) => f.kind === 'image');
  const imageIndex = entry?.kind === 'image' ? images.findIndex((f) => f.path === entry.path) : -1;
  const go = (delta: number) => {
    const next = images[(imageIndex + delta + images.length) % images.length];
    if (next) onNavigate(next);
  };

  return (
    <dialog
      ref={ref}
      className="modal"
      style={{ '--modal-width': entry?.kind === 'audio' ? '34rem' : '72rem' } as CSSProperties}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => e.target === ref.current && onClose()}
      onKeyDown={(e) => {
        if (imageIndex >= 0 && e.key === 'ArrowRight') go(1);
        if (imageIndex >= 0 && e.key === 'ArrowLeft') go(-1);
      }}
      aria-label={entry ? m.previewOf(entry.name) : m.preview}
    >
      {entry && (
        <div className="card overflow-hidden shadow-[0_32px_80px_-16px_rgb(0_0_0/0.5)]">
          <div className="flex items-center gap-3 border-b border-line px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-ink" title={entry.name}>
                {entry.name}
              </p>
              <p className="text-xs text-ink-3">{formatBytes(entry.size)}</p>
            </div>
            <a href={fileUrl.download(entry.path)} className={buttonClasses('ghost', 'sm')} download>
              <Download className="size-4" /> {c.download}
            </a>
            <IconButton label={c.close} size="sm" onClick={onClose}>
              <X className="size-4" />
            </IconButton>
          </div>

          <div className="bg-black/90">
            {failed ? (
              <div className="flex flex-col items-center gap-3 px-6 py-16 text-center">
                <TriangleAlert className="size-8 text-warning" />
                <p className="text-sm font-medium text-white">{m.unsupported}</p>
                <p className="max-w-md text-[13px] text-white/60">{m.unsupportedHint}</p>
              </div>
            ) : entry.kind === 'video' ? (
              <video
                key={entry.path}
                src={fileUrl.stream(entry.path)}
                className="max-h-[75dvh] w-full"
                controls
                autoPlay
                playsInline
                preload="metadata"
                onError={() => setFailed(true)}
              >
                {subtitleTracks(entry, siblings).map((t) => (
                  <track
                    key={t.key}
                    kind="subtitles"
                    src={t.src}
                    label={t.label}
                    srcLang={t.lang}
                    default={t.isDefault}
                  />
                ))}
              </video>
            ) : entry.kind === 'audio' ? (
              <div className="flex flex-col items-center gap-6 bg-gradient-to-br from-indigo-500/30 via-violet-500/20 to-cyan-400/20 px-6 py-10">
                <div className="flex size-24 items-center justify-center rounded-3xl bg-white/10 ring-1 ring-white/20 backdrop-blur">
                  <Music className="size-10 text-white" />
                </div>
                <audio
                  key={entry.path}
                  className="w-full"
                  controls
                  autoPlay
                  src={fileUrl.stream(entry.path)}
                  onError={() => setFailed(true)}
                />
              </div>
            ) : entry.kind === 'image' ? (
              <div className="relative flex items-center justify-center">
                <img
                  key={entry.path}
                  src={fileUrl.stream(entry.path)}
                  alt={entry.name}
                  className="max-h-[78dvh] w-auto object-contain"
                  onError={() => setFailed(true)}
                />
                {images.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() => go(-1)}
                      className="absolute left-3 flex size-10 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur hover:bg-black/70"
                      aria-label={m.previous}
                    >
                      <ChevronLeft className="size-5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => go(1)}
                      className="absolute right-3 flex size-10 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur hover:bg-black/70"
                      aria-label={m.next}
                    >
                      <ChevronRight className="size-5" />
                    </button>
                    <span className="absolute bottom-3 rounded-full bg-black/60 px-2.5 py-1 text-xs tabular-nums text-white">
                      {imageIndex + 1} / {images.length}
                    </span>
                  </>
                )}
              </div>
            ) : (
              <div className="bg-surface">
                <TextPreview entry={entry} />
              </div>
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}
