import { ApiError, fileUrl } from './api.ts';
import { defineMessages, getLang, messagesFor } from './i18n.tsx';
import type { MediaInfo } from './types.ts';

/**
 * Lecture d'une vidéo convertie par le serveur au fil de l'eau (Media Source Extensions).
 *
 * Le flux porte les horodatages de la vidéo d'origine et la durée est connue d'avance : les
 * commandes habituelles du navigateur fonctionnent. Avancer au-delà de ce qui est chargé demande
 * un nouveau flux à partir de la position voulue. Le chargement garde une minute d'avance ; au-delà
 * il attend, et la conversion avec lui.
 */

const messages = defineMessages({
  fr: { interrupted: 'La conversion s’est interrompue.' },
  en: { interrupted: 'The conversion was interrupted.' },
});

/** Avance chargée, et part déjà vue gardée pour revenir un peu en arrière (secondes). */
const AHEAD_S = 60;
const BEHIND_S = 30;
/** Marge avant la position demandée, pour qu'elle soit toujours couverte par le flux. */
const LEAD_S = 1;
/** Le curseur que l'on fait glisser émet beaucoup de positions : seule la dernière compte. */
const SEEK_DELAY_MS = 250;
const MAX_FAILURES = 3;

/** H.264 High 4.2 et AAC, produits par le serveur quand la vidéo n'est pas recopiée. */
const ENCODED_VIDEO = 'avc1.64002A';
const AUDIO = 'mp4a.40.2';

// iPhone : seule la variante « gérée » existe.
const Source: typeof MediaSource | undefined =
  typeof window === 'undefined'
    ? undefined
    : (window.MediaSource ?? (window as { ManagedMediaSource?: typeof MediaSource }).ManagedMediaSource);

export const conversionSupported = (): boolean =>
  Source?.isTypeSupported(`video/mp4; codecs="${ENCODED_VIDEO},${AUDIO}"`) ?? false;

/** Le navigateur lit-il lui-même ce fichier ? Son conteneur peut encore lui déplaire. */
export function playsDirectly(info: MediaInfo): boolean {
  const probe = document.createElement('video');
  const plays = (mime: string | null) =>
    mime !== null && ['mp4', 'webm'].some((container) => probe.canPlayType(`video/${container}; codecs="${mime}"`));
  const [audio] = info.audio;
  return (!info.video || plays(info.video.mime)) && (!audio || plays(audio.mime));
}

const canCopyVideo = ({ video }: MediaInfo): boolean =>
  Boolean(video?.copyable && Source?.isTypeSupported(`video/mp4; codecs="${video.mime}"`));

export interface ConvertedPlayback {
  path: string;
  info: MediaInfo;
  /** Piste audio choisie (null : la première). */
  audio: number | null;
  /** Position de départ, en secondes. */
  start: number;
  onError: (message: string) => void;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Branche un élément vidéo sur le flux converti ; la fonction renvoyée arrête tout. */
export function playConverted(media: HTMLMediaElement, playback: ConvertedPlayback): () => void {
  const { path, info, audio, start, onError } = playback;
  const copyVideo = canCopyVideo(info);
  const codecs = [info.video && (copyVideo ? info.video.mime : ENCODED_VIDEO), info.audio.length > 0 && AUDIO].filter(
    Boolean,
  );
  const source = new Source!();
  const url = URL.createObjectURL(source);
  let buffer: SourceBuffer;
  let current = new AbortController();
  let loading: Promise<void> = Promise.resolve();
  let active = false;
  let closed = false;
  let seekTimer = 0;

  const isBuffered = (time: number) => {
    for (let i = 0; i < buffer.buffered.length; i++) {
      if (time >= buffer.buffered.start(i) && time < buffer.buffered.end(i)) return true;
    }
    return false;
  };
  const bufferedEnd = () => (buffer.buffered.length ? buffer.buffered.end(buffer.buffered.length - 1) : null);

  const settled = async () => {
    if (buffer.updating) await new Promise((resolve) => buffer.addEventListener('updateend', resolve, { once: true }));
  };
  const remove = async (from: number, to: number) => {
    if (closed || buffer.buffered.length === 0 || to <= from) return;
    buffer.remove(from, to);
    await settled();
  };

  const append = async (chunk: Uint8Array<ArrayBuffer>, signal: AbortSignal) => {
    while (!signal.aborted) {
      try {
        buffer.appendBuffer(chunk);
        await settled();
        return;
      } catch (error) {
        if ((error as Error).name !== 'QuotaExceededError') throw error;
        // Mémoire du navigateur pleine : ce qui a été vu est libéré, le reste attend.
        await remove(0, media.currentTime - LEAD_S);
        await sleep(500);
      }
    }
  };

  /** Lit un flux jusqu'au bout. Renvoie faux si la connexion est coupée en route. */
  const pump = async (from: number, signal: AbortSignal): Promise<boolean> => {
    let response: Response;
    try {
      response = await fetch(fileUrl.converted(path, { start: from, audio, copyVideo }), {
        signal,
        credentials: 'same-origin',
        headers: { 'X-Nimbus-Lang': getLang() },
      });
    } catch {
      return false;
    }
    if (!response.ok || !response.body) {
      const body = (await response.json().catch(() => null)) as { message?: string } | null;
      throw new ApiError(body?.message ?? messagesFor(messages).interrupted, response.status, 'CONVERSION_FAILED');
    }
    const reader = response.body.getReader();
    while (!signal.aborted) {
      const chunk = await reader.read().catch(() => null);
      if (!chunk) return false;
      if (chunk.done) return true;
      await append(chunk.value, signal);
      if (signal.aborted) break;
      const first = buffer.buffered.length ? buffer.buffered.start(0) : null;
      // Première image un peu après la position demandée : la lecture part de cette image.
      if (first !== null && first > media.currentTime && first - media.currentTime < 3) media.currentTime = first;
      if (first !== null && first < media.currentTime - 2 * BEHIND_S) await remove(0, media.currentTime - BEHIND_S);
      while (!signal.aborted && (bufferedEnd() ?? 0) - media.currentTime > AHEAD_S) await sleep(500);
    }
    return true;
  };

  const run = async (from: number, signal: AbortSignal) => {
    await settled();
    if (signal.aborted) return;
    if (source.readyState === 'open') buffer.abort();
    await remove(0, Infinity);
    for (let failures = 0, at = from; !signal.aborted;) {
      if (await pump(Math.max(0, at - LEAD_S), signal)) {
        if (!signal.aborted && source.readyState === 'open') source.endOfStream();
        return;
      }
      if (signal.aborted) return;
      // Coupure (réseau, ou longue pause) : on reprend après ce qui est déjà chargé.
      const next = bufferedEnd() ?? from;
      failures = next > at ? 0 : failures + 1;
      if (failures >= MAX_FAILURES) throw new Error(messagesFor(messages).interrupted);
      at = next;
      buffer.abort();
      await sleep(1000 * failures);
    }
  };

  const load = (from: number) => {
    current.abort();
    current = new AbortController();
    const { signal } = current;
    active = true;
    loading = loading
      .then(() => run(from, signal))
      .catch((error: Error) => {
        if (!signal.aborted) onError(error.message);
      })
      .finally(() => {
        if (!signal.aborted) active = false;
      });
  };

  const onSeeking = () => {
    clearTimeout(seekTimer);
    if (isBuffered(media.currentTime)) return;
    seekTimer = window.setTimeout(
      () => !closed && !isBuffered(media.currentTime) && load(media.currentTime),
      SEEK_DELAY_MS,
    );
  };
  // Le navigateur a pu libérer une partie déjà chargée.
  const onWaiting = () => {
    if (!active && !media.ended && !isBuffered(media.currentTime) && media.currentTime < source.duration - LEAD_S) {
      load(media.currentTime);
    }
  };

  source.addEventListener(
    'sourceopen',
    () => {
      URL.revokeObjectURL(url);
      if (info.duration > 0) source.duration = info.duration;
      buffer = source.addSourceBuffer(`video/mp4; codecs="${codecs.join(',')}"`);
      media.currentTime = start;
      load(start);
      media.addEventListener('seeking', onSeeking);
      media.addEventListener('waiting', onWaiting);
    },
    { once: true },
  );
  media.disableRemotePlayback = true; // exigé par la variante « gérée »
  media.src = url;

  return () => {
    closed = true;
    clearTimeout(seekTimer);
    current.abort();
    media.removeEventListener('seeking', onSeeking);
    media.removeEventListener('waiting', onWaiting);
    media.disableRemotePlayback = false;
    media.removeAttribute('src');
    media.load();
  };
}
