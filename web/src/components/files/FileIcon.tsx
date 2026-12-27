import { Archive, Captions, Disc3, File, FileText, Film, Folder, Image, Music, type LucideIcon } from 'lucide-react';
import { cn } from '../../lib/cn.ts';
import { defineMessages, useMessages } from '../../lib/i18n.tsx';
import type { FileKindName } from '../../lib/types.ts';

const KINDS: Record<FileKindName, { icon: LucideIcon; className: string }> = {
  folder: { icon: Folder, className: 'bg-brand-soft text-brand-ink ring-brand/20' },
  video: { icon: Film, className: 'bg-dl/10 text-dl ring-dl/20' },
  audio: { icon: Music, className: 'bg-ul/10 text-ul ring-ul/20' },
  image: { icon: Image, className: 'bg-s3/10 text-s3 ring-s3/20' },
  subtitle: { icon: Captions, className: 'bg-surface-2 text-ink-2 ring-line' },
  text: { icon: FileText, className: 'bg-surface-2 text-ink-2 ring-line' },
  pdf: { icon: FileText, className: 'bg-critical/10 text-critical ring-critical/20' },
  archive: { icon: Archive, className: 'bg-s4/12 text-s4 ring-s4/25' },
  disc: { icon: Disc3, className: 'bg-surface-2 text-ink-2 ring-line' },
  other: { icon: File, className: 'bg-surface-2 text-ink-3 ring-line' },
};

const messages = defineMessages<Record<FileKindName, string>>({
  fr: {
    folder: 'Dossier',
    video: 'Vidéo',
    audio: 'Audio',
    image: 'Image',
    subtitle: 'Sous-titres',
    text: 'Texte',
    pdf: 'PDF',
    archive: 'Archive',
    disc: 'Image disque',
    other: 'Fichier',
  },
  en: {
    folder: 'Folder',
    video: 'Video',
    audio: 'Audio',
    image: 'Image',
    subtitle: 'Subtitles',
    text: 'Text',
    pdf: 'PDF',
    archive: 'Archive',
    disc: 'Disc image',
    other: 'File',
  },
});

/** Nom de chaque type de fichier, dans la langue courante. */
export const useKindLabels = () => useMessages(messages);

export function FileIcon({ kind, className }: { kind: FileKindName; className?: string }) {
  const labels = useKindLabels();
  const meta = KINDS[kind] ?? KINDS.other;
  const Icon = meta.icon;
  return (
    <span
      className={cn(
        'flex size-9 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset',
        meta.className,
        className,
      )}
      title={labels[kind] ?? labels.other}
    >
      <Icon className="size-[18px]" aria-hidden />
    </span>
  );
}

export const isPreviewable = (kind: FileKindName) =>
  kind === 'video' || kind === 'audio' || kind === 'image' || kind === 'text' || kind === 'subtitle';
