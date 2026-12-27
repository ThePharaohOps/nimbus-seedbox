import type { FastifyBaseLogger } from 'fastify';
import type { Database } from '../db.ts';
import { badRequest } from '../errors.ts';
import type { SecretBox } from '../lib/crypto.ts';
import { readSetting, writeSetting } from './settings.ts';

/**
 * Jellyfin ou Plex : la bibliothèque est actualisée quand un téléchargement (ou une extraction)
 * se termine. L'adresse, choisie par un administrateur, est normalement sur le réseau local.
 */

export const LIBRARY_KINDS = ['jellyfin', 'plex'] as const;
export type LibraryKind = (typeof LIBRARY_KINDS)[number];

interface StoredSettings {
  kind: LibraryKind | null;
  url: string;
  /** Clé d'API chiffrée. */
  token: string;
}

export interface LibraryInput {
  kind: LibraryKind | null;
  url: string;
  /** Vide : la clé enregistrée est conservée, tant que l'adresse ne change pas. */
  token: string;
}

export interface LibraryStatus {
  kind: LibraryKind | null;
  url: string;
  hasToken: boolean;
  /** Dernière actualisation depuis le démarrage du panneau. */
  last: { at: number; error: string | null } | null;
}

const SETTINGS_KEY = 'mediaLibrary';
const DEFAULTS: StoredSettings = { kind: null, url: '', token: '' };
/** Plusieurs téléchargements qui se suivent ne déclenchent qu'une actualisation. */
const DELAY_MS = 30_000;
const TIMEOUT_MS = 15_000;

interface Target {
  kind: LibraryKind;
  url: string;
  token: string;
}

export class MediaLibraryService {
  readonly #db: Database;
  readonly #box: SecretBox;
  readonly #delayMs: number;
  #timer: NodeJS.Timeout | null = null;
  #last: LibraryStatus['last'] = null;

  constructor(db: Database, box: SecretBox, options: { delayMs?: number } = {}) {
    this.#db = db;
    this.#box = box;
    this.#delayMs = options.delayMs ?? DELAY_MS;
  }

  status(): LibraryStatus {
    const { kind, url, token } = this.#stored();
    return { kind, url, hasToken: token !== '', last: this.#last };
  }

  /** Complète une saisie avec la clé enregistrée ; null si l'intégration est désactivée. */
  resolve(input: LibraryInput): Target | null {
    if (input.kind === null) return null;
    const url = input.url.trim().replace(/\/+$/, '');
    if (!URL.canParse(url) || !/^https?:$/.test(new URL(url).protocol)) {
      throw badRequest('Adresse du serveur multimédia invalide', 'INVALID_LIBRARY');
    }
    const stored = this.#stored();
    // Une clé enregistrée n'est jamais envoyée à une autre adresse que la sienne.
    const reusable = stored.token !== '' && stored.kind === input.kind && stored.url === url;
    const token = input.token.trim() || (reusable ? this.#open(stored.token) : '');
    if (!token) throw badRequest('Clé d’API requise', 'INVALID_LIBRARY');
    return { kind: input.kind, url, token };
  }

  save(target: Target | null): void {
    writeSetting(
      this.#db,
      SETTINGS_KEY,
      target ? { kind: target.kind, url: target.url, token: this.#box.seal(target.token) } : DEFAULTS,
    );
    this.#last = null;
  }

  /** Vérifie l'adresse et la clé ; renvoie le nom du serveur. */
  async test(target: Target): Promise<string> {
    const response = await call(target, target.kind === 'jellyfin' ? '/System/Info' : '/library/sections');
    const body = (await response.json().catch(() => ({}))) as { ServerName?: string; Version?: string };
    return target.kind === 'jellyfin' ? [body.ServerName, body.Version].filter(Boolean).join(' ') : 'Plex';
  }

  /** Demande une actualisation, regroupée avec celles des secondes suivantes. */
  schedule(log: FastifyBaseLogger): void {
    if (this.#timer || this.#stored().kind === null) return;
    this.#timer = setTimeout(() => {
      this.#timer = null;
      void this.refresh().catch((error: unknown) => {
        log.warn({ reason: (error as Error).message }, 'Actualisation de la bibliothèque impossible');
      });
    }, this.#delayMs);
    this.#timer.unref();
  }

  stop(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
  }

  async refresh(): Promise<void> {
    const { kind, url, token } = this.#stored();
    if (kind === null) return;
    try {
      const target = { kind, url, token: this.#open(token) };
      if (kind === 'jellyfin') await call(target, '/Library/Refresh', 'POST');
      else await call(target, '/library/sections/all/refresh');
      this.#last = { at: Date.now(), error: null };
    } catch (error) {
      this.#last = { at: Date.now(), error: (error as Error).message };
      throw error;
    }
  }

  #stored(): StoredSettings {
    return readSetting(this.#db, SETTINGS_KEY, DEFAULTS);
  }

  /** Clé illisible (APP_SECRET changé) : à ressaisir. */
  #open(sealed: string): string {
    try {
      return this.#box.open(sealed);
    } catch {
      return '';
    }
  }
}

async function call(target: Target, path: string, method: 'GET' | 'POST' = 'GET'): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (target.kind === 'jellyfin') headers.Authorization = `MediaBrowser Token="${target.token.replaceAll('"', '')}"`;
  else headers['X-Plex-Token'] = target.token;
  const response = await fetch(target.url + path, {
    method,
    headers,
    redirect: 'error', // la clé ne suit jamais une redirection vers un autre serveur
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch((error: Error) => {
    throw new Error(error.name === 'TimeoutError' ? 'délai dépassé' : 'serveur injoignable');
  });
  if (response.status === 401 || response.status === 403) throw new Error('clé d’API refusée');
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response;
}
