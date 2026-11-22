import { Archive, Captions, Disc3, File, FileText, Film, Folder, Image, Music, type LucideIcon } from 'lucide-react';
import { cn } from '../../lib/cn.ts';
import type { FileKindName } from '../../lib/types.ts';

const KINDS: Record<FileKindName, { icon: LucideIcon; className: string; label: string }> = {
  folder: { icon: Folder, className: 'bg-brand-soft text-brand-ink ring-brand/20', label: 'Dossier' },
  video: { icon: Film, className: 'bg-dl/10 text-dl ring-dl/20', label: 'Vidéo' },
  audio: { icon: Music, className: 'bg-ul/10 text-ul ring-ul/20', label: 'Audio' },
  image: { icon: Image, className: 'bg-s3/10 text-s3 ring-s3/20', label: 'Image' },
  subtitle: { icon: Captions, className: 'bg-surface-2 text-ink-2 ring-line', label: 'Sous-titres' },
  text: { icon: FileText, className: 'bg-surface-2 text-ink-2 ring-line', label: 'Texte' },
  pdf: { icon: FileText, className: 'bg-critical/10 text-critical ring-critical/20', label: 'PDF' },
  archive: { icon: Archive, className: 'bg-s4/12 text-s4 ring-s4/25', label: 'Archive' },
  disc: { icon: Disc3, className: 'bg-surface-2 text-ink-2 ring-line', label: 'Image disque' },
  other: { icon: File, className: 'bg-surface-2 text-ink-3 ring-line', label: 'Fichier' },
};

export function FileIcon({ kind, className }: { kind: FileKindName; className?: string }) {
  const meta = KINDS[kind] ?? KINDS.other;
  const Icon = meta.icon;
  return (
    <span
      className={cn(
        'flex size-9 shrink-0 items-center justify-center rounded-xl ring-1 ring-inset',
        meta.className,
        className,
      )}
      title={meta.label}
    >
      <Icon className="size-[18px]" aria-hidden />
    </span>
  );
}

export const isPreviewable = (kind: FileKindName) =>
  kind === 'video' || kind === 'audio' || kind === 'image' || kind === 'text' || kind === 'subtitle';
