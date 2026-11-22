import { useQuery } from '@tanstack/react-query';
import { Clock, Download, FolderArchive, Link2Off, ShieldCheck } from 'lucide-react';
import { useParams } from 'react-router';
import { FileIcon } from '../components/files/FileIcon.tsx';
import { LogoMark } from '../components/Logo.tsx';
import { buttonClasses } from '../components/ui/button.tsx';
import { Spinner } from '../components/ui/feedback.tsx';
import { ApiError, api, fileUrl } from '../lib/api.ts';
import { formatBytes, formatDate } from '../lib/format.ts';

const KIND_BY_EXT: Record<string, 'video' | 'audio' | 'image' | 'archive' | 'disc' | 'text'> = {
  mkv: 'video',
  mp4: 'video',
  avi: 'video',
  webm: 'video',
  mov: 'video',
  mp3: 'audio',
  flac: 'audio',
  m4a: 'audio',
  ogg: 'audio',
  wav: 'audio',
  jpg: 'image',
  jpeg: 'image',
  png: 'image',
  gif: 'image',
  webp: 'image',
  zip: 'archive',
  rar: 'archive',
  '7z': 'archive',
  iso: 'disc',
  txt: 'text',
  nfo: 'text',
};

export function PublicSharePage() {
  const { token = '' } = useParams();
  const { data, error, isLoading } = useQuery({
    queryKey: ['public-share', token],
    queryFn: () => api.publicShare(token),
    retry: false,
  });
  const ext = data?.name.split('.').pop()?.toLowerCase() ?? '';

  return (
    <div className="relative flex min-h-dvh items-center justify-center overflow-hidden bg-[#08090c] px-5 py-12 text-white">
      <div className="aurora opacity-80" aria-hidden />
      <div className="grid-pattern absolute inset-0" aria-hidden />
      <div className="relative w-full max-w-md">
        <div className="mb-8 flex items-center justify-center gap-2.5">
          <LogoMark className="size-8" />
          <span className="text-lg font-semibold tracking-tight">{data?.appName ?? 'Nimbus'}</span>
        </div>
        <div className="rounded-3xl border border-white/10 bg-white/[0.06] p-7 shadow-[0_32px_80px_-24px_rgb(0_0_0/0.6)] backdrop-blur-2xl">
          {isLoading ? (
            <div className="flex justify-center py-12">
              <Spinner className="text-white/60" />
            </div>
          ) : error || !data ? (
            <div className="py-6 text-center">
              <div className="mx-auto mb-5 flex size-14 items-center justify-center rounded-2xl bg-white/10">
                <Link2Off className="size-6 text-white/80" />
              </div>
              <h1 className="text-lg font-semibold">Lien indisponible</h1>
              <p className="mt-2 text-sm text-white/60">
                {error instanceof ApiError && error.status !== 404
                  ? error.message
                  : 'Ce lien de partage n’existe pas, a expiré ou a été révoqué.'}
              </p>
            </div>
          ) : (
            <div className="text-center">
              <FileIcon
                kind={data.isDir ? 'folder' : (KIND_BY_EXT[ext] ?? 'other')}
                className="mx-auto size-16 rounded-2xl [&>svg]:size-7"
              />
              <p className="mt-5 text-xs font-medium uppercase tracking-wider text-white/50">On a partagé avec vous</p>
              <h1 className="mt-2 break-words text-xl font-semibold leading-snug">{data.name}</h1>
              <p className="mt-2 text-sm text-white/60">
                {data.isDir ? 'Dossier · téléchargé au format ZIP' : formatBytes(data.size ?? 0)}
              </p>
              <a
                href={fileUrl.share(token)}
                className={buttonClasses(
                  'primary',
                  'lg',
                  'mt-7 w-full bg-white text-[#0c111d] shadow-none hover:bg-white/90',
                )}
                download
              >
                {data.isDir ? <FolderArchive className="size-5" /> : <Download className="size-5" />}
                Télécharger
              </a>
              <div className="mt-6 flex flex-col items-center gap-1.5 text-xs text-white/50">
                {data.expiresAt && (
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="size-3.5" /> Disponible jusqu’au {formatDate(data.expiresAt)}
                  </span>
                )}
                {data.downloadsLeft !== null && (
                  <span>
                    {data.downloadsLeft} téléchargement{data.downloadsLeft > 1 ? 's' : ''} restant
                    {data.downloadsLeft > 1 ? 's' : ''}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
        <p className="mt-6 flex items-center justify-center gap-1.5 text-xs text-white/40">
          <ShieldCheck className="size-3.5" /> Partagé depuis une seedbox privée
        </p>
      </div>
    </div>
  );
}
