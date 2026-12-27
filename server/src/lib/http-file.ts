import fs from 'node:fs';
import path from 'node:path';
import type { FastifyReply, FastifyRequest } from 'fastify';

/**
 * Types servis « inline » (lecture dans le navigateur). Tout le reste est forcé en
 * téléchargement `application/octet-stream`. Le HTML, le SVG, le XML ou le JavaScript ne
 * sont JAMAIS servis inline : un fichier malveillant contenu dans un torrent pourrait
 * sinon exécuter du script sur l'origine du panneau (XSS stocké).
 */
const INLINE_TYPES: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  mov: 'video/quicktime',
  ogv: 'video/ogg',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  m4b: 'audio/mp4',
  aac: 'audio/aac',
  flac: 'audio/flac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  wav: 'audio/wav',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
};

/** Vidéos et sons que les navigateurs ne lisent pas : lisibles seulement après conversion. */
const CONVERTED_VIDEO_EXT = new Set(['avi', 'wmv', 'flv', 'mpg', 'mpeg', 'ts', 'm2ts', 'mts', 'vob', 'divx', '3gp']);
const CONVERTED_AUDIO_EXT = new Set(['ac3', 'eac3', 'dts', 'wma', 'ape', 'mka', 'aiff']);

/** Fichiers texte affichables, toujours servis en text/plain (jamais interprétés). */
const TEXT_EXT = new Set([
  'txt',
  'nfo',
  'log',
  'md',
  'srt',
  'vtt',
  'ass',
  'ssa',
  'sub',
  'sfv',
  'md5',
  'sha1',
  'sha256',
  'json',
  'csv',
  'ini',
  'cue',
  'm3u',
  'm3u8',
  'yml',
  'yaml',
  'toml',
  'xml',
  'conf',
  'diz',
]);

export type FileKind = 'video' | 'audio' | 'image' | 'text' | 'subtitle' | 'archive' | 'disc' | 'pdf' | 'other';

const ARCHIVE_EXT = new Set(['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'zst']);
const DISC_EXT = new Set(['iso', 'img', 'dmg', 'bin', 'nrg']);
// Les PDF sont toujours téléchargés : la visionneuse intégrée des navigateurs ne fonctionne
// pas dans le bac à sable CSP appliqué aux fichiers utilisateurs.
const SUBTITLE_EXT = new Set(['srt', 'vtt', 'ass', 'ssa', 'sub']);

export function extOf(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

export function fileKind(name: string): FileKind {
  const ext = extOf(name);
  if (SUBTITLE_EXT.has(ext)) return 'subtitle';
  const inline = INLINE_TYPES[ext];
  if (inline?.startsWith('video/') || CONVERTED_VIDEO_EXT.has(ext)) return 'video';
  if (inline?.startsWith('audio/') || CONVERTED_AUDIO_EXT.has(ext)) return 'audio';
  if (inline?.startsWith('image/')) return 'image';
  if (ext === 'pdf') return 'pdf';
  if (TEXT_EXT.has(ext)) return 'text';
  if (ARCHIVE_EXT.has(ext)) return 'archive';
  if (DISC_EXT.has(ext)) return 'disc';
  return 'other';
}

/** Type MIME sûr pour un affichage inline, ou null si le fichier doit être téléchargé. */
export function inlineContentType(name: string): string | null {
  const ext = extOf(name);
  if (INLINE_TYPES[ext]) return INLINE_TYPES[ext];
  if (TEXT_EXT.has(ext)) return 'text/plain; charset=utf-8';
  return null;
}

/** En-tête Content-Disposition conforme RFC 6266 / RFC 5987 (noms UTF-8). */
export function contentDisposition(type: 'inline' | 'attachment', filename: string): string {
  const clean = filename.replace(/[\r\n"\\]/g, '_');
  const fallback = clean.replace(/[^\x20-\x7e]/g, '_');
  const encoded = encodeURIComponent(clean).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${type}; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}

export type ByteRange = { start: number; end: number };

/**
 * Analyse un en-tête Range (une seule plage). Retourne null si absent ou non pris en charge
 * (on répond alors 200 avec le fichier complet), 'unsatisfiable' pour un 416.
 */
export function parseRange(header: string | undefined, size: number): ByteRange | 'unsatisfiable' | null {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;
  const [, startRaw = '', endRaw = ''] = match;
  if (startRaw === '' && endRaw === '') return null;
  if (size === 0) return 'unsatisfiable';
  let start: number;
  let end: number;
  if (startRaw === '') {
    const suffix = Number(endRaw);
    if (suffix === 0) return 'unsatisfiable';
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(startRaw);
    end = endRaw === '' ? size - 1 : Math.min(Number(endRaw), size - 1);
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size) {
    return 'unsatisfiable';
  }
  return { start, end };
}

/** En-têtes appliqués à toute réponse contenant un fichier utilisateur. */
export function hardenFileResponse(reply: FastifyReply): void {
  reply
    .header('X-Content-Type-Options', 'nosniff')
    // Même si un navigateur décidait d'interpréter le contenu, le bac à sable sans script
    // l'isole complètement.
    .header(
      'Content-Security-Policy',
      "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox",
    )
    .header('Cross-Origin-Resource-Policy', 'same-origin');
}

export interface SendFileOptions {
  disposition: 'inline' | 'attachment';
  filename?: string;
}

/** Envoie un fichier avec prise en charge des requêtes partielles (lecture vidéo, reprise). */
export async function sendFile(
  request: FastifyRequest,
  reply: FastifyReply,
  absPath: string,
  options: SendFileOptions,
): Promise<FastifyReply> {
  const stat = await fs.promises.stat(absPath);
  const name = options.filename ?? path.basename(absPath);
  const inlineType = options.disposition === 'inline' ? inlineContentType(name) : null;
  const disposition = inlineType ? 'inline' : 'attachment';
  const etag = `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;

  hardenFileResponse(reply);
  reply
    .header('Accept-Ranges', 'bytes')
    .header('ETag', etag)
    .header('Last-Modified', stat.mtime.toUTCString())
    .header('Cache-Control', 'private, no-cache')
    .header('Content-Type', inlineType ?? 'application/octet-stream')
    .header('Content-Disposition', contentDisposition(disposition, name));

  const ifRange = request.headers['if-range'];
  const range = ifRange && ifRange !== etag ? null : parseRange(request.headers.range, stat.size);

  if (range === 'unsatisfiable') {
    return reply.code(416).header('Content-Range', `bytes */${stat.size}`).send();
  }

  const isHead = request.method === 'HEAD';
  if (range) {
    reply
      .code(206)
      .header('Content-Range', `bytes ${range.start}-${range.end}/${stat.size}`)
      .header('Content-Length', range.end - range.start + 1);
    if (isHead) return reply.send();
    return reply.send(fs.createReadStream(absPath, { start: range.start, end: range.end, highWaterMark: 1 << 20 }));
  }

  reply.header('Content-Length', stat.size);
  if (isHead) return reply.send();
  if (stat.size === 0) return reply.send('');
  return reply.send(fs.createReadStream(absPath, { highWaterMark: 1 << 20 }));
}

/** Convertit des sous-titres SubRip (.srt) en WebVTT pour la balise <track>. */
export function srtToVtt(srt: string): string {
  const body = srt
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  return `WEBVTT\n\n${body}`;
}
