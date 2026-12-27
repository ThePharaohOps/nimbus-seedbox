import fs from 'node:fs';
import type { Socket } from 'node:net';
import type { Readable } from 'node:stream';
import { HttpError, badRequest } from '../errors.ts';
import { runTool, spawnTool, toolAvailable } from '../lib/process.ts';

/**
 * Lecture des vidéos que les navigateurs ne savent pas lire (HEVC, DTS, AC-3, AVI…). FFmpeg les
 * convertit à la volée en MP4 fragmenté (H.264 + AAC), envoyé au fil de la conversion : rien
 * n'est écrit sur le disque. Une piste vidéo déjà lisible est recopiée telle quelle, ce qui ne
 * coûte presque rien ; seul le reste demande du processeur.
 *
 * Les horodatages du flux sont ceux de la vidéo d'origine : avancer dans la lecture revient à
 * demander un nouveau flux à partir de la position voulue.
 */

export interface VideoTrack {
  index: number;
  codec: string;
  /** Codec au format RFC 6381, pour demander au navigateur s'il sait le lire (null : inconnu). */
  mime: string | null;
  /** Peut être recopiée dans le flux converti, si le navigateur la lit. */
  copyable: boolean;
  width: number;
  height: number;
}

export interface AudioTrack {
  index: number;
  codec: string;
  mime: string | null;
  channels: number;
  language: string | null;
  title: string | null;
}

export interface MediaInfo {
  /** En secondes (0 : inconnue). */
  duration: number;
  video: VideoTrack | null;
  audio: AudioTrack[];
}

export interface ConversionRequest {
  /** Position de départ, en secondes. */
  start: number;
  /** Piste audio (null : la première). */
  audio: number | null;
  /** Recopier la vidéo sans la convertir : le navigateur sait la lire. */
  copyVideo: boolean;
}

export interface MediaOptions {
  conversion: boolean;
  maxConversions: number;
  ffmpeg: string;
  ffprobe: string;
  /** Durée sans lecture après laquelle une conversion s'arrête (tests). */
  idleMs?: number;
}

interface ProbeStream {
  index: number;
  codec_type?: string;
  codec_name?: string;
  profile?: string;
  level?: number;
  pix_fmt?: string;
  width?: number;
  height?: number;
  channels?: number;
  disposition?: { attached_pic?: number };
  tags?: { language?: string; title?: string };
}

/**
 * Formats acceptés par FFmpeg. Les listes de lecture (HLS, concat…) en sont exclues : déguisées
 * en vidéo dans un torrent, elles feraient lire d'autres fichiers ou des adresses du réseau.
 */
const FORMATS =
  'matroska,webm,mov,mp4,m4a,3gp,3g2,mj2,avi,asf,flv,live_flv,mpeg,mpegts,mpegvideo,ogg,mp3,aac,ac3,eac3,dts,flac,wav,ape,aiff';
const INPUT_LIMITS = ['-protocol_whitelist', 'file', '-format_whitelist', FORMATS];

const PROBE_TIMEOUT_MS = 30_000;
const PROBE_CACHE = 200;
/** Attente d'une place quand trop de conversions tournent (avancer en libère une aussitôt). */
const SLOT_WAIT_MS = 5_000;
/** Lecture en pause : la conversion s'arrête, et reprendra d'où il faut si la lecture continue. */
const IDLE_MS = 2 * 60_000;

const hex = (value: number) => value.toString(16).padStart(2, '0').toUpperCase();

/** Vidéo que FFmpeg peut recopier dans un MP4, si le navigateur la lit. */
function videoMime(stream: ProbeStream): string | null {
  const level = stream.level ?? 0;
  if (stream.codec_name === 'h264' && level > 0) {
    if (stream.pix_fmt !== 'yuv420p' && stream.pix_fmt !== 'yuvj420p') return null;
    const profiles: Record<string, string> = {
      'Constrained Baseline': '42E0',
      Baseline: '4200',
      Main: '4D00',
      High: '6400',
    };
    const profile = profiles[stream.profile ?? ''];
    return profile ? `avc1.${profile}${hex(level)}` : null;
  }
  if (stream.codec_name === 'hevc' && level > 0) {
    if (stream.profile === 'Main') return `hvc1.1.6.L${level}.B0`;
    if (stream.profile === 'Main 10') return `hvc1.2.4.L${level}.B0`;
  }
  if (stream.codec_name === 'vp8') return 'vp8';
  if (stream.codec_name === 'vp9') return stream.pix_fmt === 'yuv420p' ? 'vp09.00.50.08' : 'vp09.02.50.10';
  if (stream.codec_name === 'av1') return stream.pix_fmt === 'yuv420p' ? 'av01.0.12M.08' : 'av01.0.12M.10';
  return null;
}

const COPYABLE = new Set(['h264', 'hevc']);

const AUDIO_MIME: Record<string, string> = {
  aac: 'mp4a.40.2',
  mp3: 'mp3',
  opus: 'opus',
  vorbis: 'vorbis',
  flac: 'flac',
  ac3: 'ac-3',
  eac3: 'ec-3',
};

export function parseProbe(json: string): MediaInfo {
  const probe = JSON.parse(json) as { format?: { duration?: string }; streams?: ProbeStream[] };
  const streams = probe.streams ?? [];
  // Une pochette d'album est déclarée comme une piste vidéo.
  const video = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const text = (value: string | undefined) => value?.trim().slice(0, 80) || null;
  return {
    duration: Number(probe.format?.duration) || 0,
    video: video
      ? {
          index: video.index,
          codec: video.codec_name ?? 'unknown',
          mime: videoMime(video),
          copyable: COPYABLE.has(video.codec_name ?? '') && videoMime(video) !== null,
          width: video.width ?? 0,
          height: video.height ?? 0,
        }
      : null,
    audio: streams
      .filter((s) => s.codec_type === 'audio')
      .map((s) => ({
        index: s.index,
        codec: s.codec_name ?? 'unknown',
        mime: AUDIO_MIME[s.codec_name ?? ''] ?? null,
        channels: s.channels ?? 0,
        language: s.tags?.language === 'und' ? null : text(s.tags?.language),
        title: text(s.tags?.title),
      })),
  };
}

/** Arguments de FFmpeg pour une conversion. */
export function conversionArgs(file: string, info: MediaInfo, request: ConversionRequest): string[] {
  const { video } = info;
  const audio = request.audio === null ? info.audio[0] : info.audio.find((track) => track.index === request.audio);
  if (request.audio !== null && !audio) throw badRequest('Piste audio introuvable');
  const args = ['-nostdin', '-hide_banner', '-loglevel', 'error', ...INPUT_LIMITS];
  if (request.start > 0) args.push('-ss', request.start.toFixed(3));
  // Horodatages d'origine conservés, comptés depuis le début de la vidéo.
  args.push('-copyts', '-start_at_zero', '-i', `file:${file}`, '-map_metadata', '-1', '-map_chapters', '-1');
  if (video) {
    args.push('-map', `0:${video.index}`);
    if (request.copyVideo && video.copyable) {
      args.push('-c:v', 'copy');
      if (video.codec === 'hevc') args.push('-tag:v', 'hvc1');
    } else {
      args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', '-maxrate', '8M', '-bufsize', '16M');
      args.push('-profile:v', 'high', '-level:v', '4.2', '-pix_fmt', 'yuv420p');
      // 1080p au plus, et une image clé toutes les 2 à 4 s : la lecture démarre vite.
      args.push(
        '-vf',
        "scale=w='min(1920,iw)':h='min(1080,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2",
      );
      args.push('-g', '96', '-keyint_min', '24');
    }
  }
  if (audio) args.push('-map', `0:${audio.index}`, '-c:a', 'aac', '-b:a', '192k', '-ac', '2');
  args.push('-max_muxing_queue_size', '2048', '-avoid_negative_ts', 'disabled');
  args.push('-movflags', '+frag_keyframe+delay_moov+default_base_moof+frag_discont');
  // Sans vidéo, il n'y a pas d'image clé pour découper le flux.
  if (!video) args.push('-frag_duration', '2000000');
  args.push('-f', 'mp4', 'pipe:1');
  return args;
}

export class MediaService {
  readonly #options: MediaOptions;
  readonly #cache = new Map<string, MediaInfo>();
  #available: Promise<boolean> | null = null;
  #running = 0;
  readonly #waiting: (() => void)[] = [];

  constructor(options: MediaOptions) {
    this.#options = options;
  }

  /** La conversion est-elle activée, et FFmpeg installé ? (vérifié une fois) */
  available(): Promise<boolean> {
    if (!this.#options.conversion) return Promise.resolve(false);
    return (this.#available ??= Promise.all([
      toolAvailable(this.#options.ffmpeg, ['-version']),
      toolAvailable(this.#options.ffprobe, ['-version']),
    ]).then((results) => results.every(Boolean)));
  }

  /** Pistes et durée d'un fichier. */
  async probe(file: string): Promise<MediaInfo> {
    await this.#assertAvailable();
    const stat = await fs.promises.stat(file);
    const key = `${file}\0${stat.size}\0${stat.mtimeMs}`;
    const cached = this.#cache.get(key);
    if (cached) return cached;
    const json = await runTool(
      this.#options.ffprobe,
      ['-v', 'error', ...INPUT_LIMITS, '-print_format', 'json', '-show_format', '-show_streams', `file:${file}`],
      { timeoutMs: PROBE_TIMEOUT_MS },
    ).catch(() => {
      throw unreadable();
    });
    const info = parseProbe(json);
    this.#cache.set(key, info);
    if (this.#cache.size > PROBE_CACHE) this.#cache.delete(this.#cache.keys().next().value!);
    return info;
  }

  /**
   * Lance une conversion. La promesse se résout au premier octet produit : une vidéo illisible
   * donne une erreur claire, pas un flux vide. Fermer le flux arrête FFmpeg.
   */
  async convert(file: string, request: ConversionRequest): Promise<Readable> {
    const args = conversionArgs(file, await this.probe(file), request);
    await this.#acquire();
    const child = spawnTool(this.#options.ffmpeg, args);
    child.once('close', () => this.#release());
    child.stderr.resume();
    child.stdout.once('close', () => child.kill('SIGKILL'));
    (child.stdout as Socket).setTimeout(this.#options.idleMs ?? IDLE_MS, () => child.stdout.destroy());
    await new Promise<void>((resolve, reject) => {
      child.stdout.once('readable', resolve);
      child.once('error', () => reject(unreadable()));
      child.once('close', () => reject(unreadable()));
    });
    // Fin sans aucune donnée : « readable » est aussi émis à la fermeture du flux.
    if (child.stdout.readableLength === 0) throw unreadable();
    return child.stdout;
  }

  async #assertAvailable(): Promise<void> {
    if (!(await this.available())) {
      throw new HttpError(503, "La conversion des vidéos n'est pas disponible sur ce serveur", 'CONVERSION_DISABLED');
    }
  }

  async #acquire(): Promise<void> {
    if (this.#running < this.#options.maxConversions) {
      this.#running++;
      return;
    }
    await new Promise<void>((resolve, reject) => {
      const grant = () => {
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        this.#waiting.splice(this.#waiting.indexOf(grant), 1);
        reject(new HttpError(503, 'Trop de vidéos sont converties en même temps : réessayez', 'CONVERSION_BUSY'));
      }, SLOT_WAIT_MS);
      this.#waiting.push(grant);
    });
  }

  /** Rend une place : au suivant s'il y en a un, sinon elle redevient libre. */
  #release(): void {
    const next = this.#waiting.shift();
    if (next) next();
    else this.#running--;
  }
}

const unreadable = () => new HttpError(422, 'Ce fichier est illisible ou endommagé', 'MEDIA_UNREADABLE');
