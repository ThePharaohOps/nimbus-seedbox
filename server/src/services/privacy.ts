import fs from 'node:fs/promises';
import { z } from 'zod';

/**
 * Confidentialité de la connexion BitTorrent : l'IP du serveur est-elle masquée ?
 *
 * - `warp` : le conteneur WARP écrit toutes les 30 s un fichier d'état (status.json),
 *   vérifié par un utilisateur non root, donc par le même chemin que qBittorrent ;
 * - `vpn`  : option Gluetun (état non surveillé par le panneau) ;
 * - `none` : aucune protection, les pairs voient l'IP du serveur.
 */
export type PrivacyMode = 'none' | 'warp' | 'vpn';

/**
 * - `protected` : le tunnel est actif, les pairs voient une IP Cloudflare ;
 * - `down`      : tunnel coupé, le coupe-circuit bloque qBittorrent (rien ne fuit) ;
 * - `unknown`   : état non vérifiable (fichier absent ou trop ancien, VPN non surveillé) ;
 * - `exposed`   : aucune protection configurée.
 */
export type PrivacyState = 'protected' | 'down' | 'unknown' | 'exposed';

export interface PrivacyStatus {
  mode: PrivacyMode;
  state: PrivacyState;
  /** Date de la dernière vérification du tunnel (ms), si connue. */
  checkedAt: number | null;
  tunnel: {
    service: string | null;
    ipv4: string | null;
    ipv6: string | null;
    /** Centre de données Cloudflare de sortie (code IATA, ex. « CDG »). */
    colo: string | null;
    /** Pays de sortie (ISO 3166-1 alpha-2). */
    loc: string | null;
  } | null;
}

/** Au-delà, le fichier n'est plus considéré comme le reflet de l'état réel. */
export const STATUS_STALE_MS = 3 * 60_000;
const CACHE_MS = 5_000;

const nullableText = (max: number, pattern: RegExp) => z.string().max(max).regex(pattern).nullable();

const StatusFile = z.object({
  version: z.literal(1),
  checkedAt: z.iso.datetime(),
  service: nullableText(32, /^[A-Za-z ]*$/),
  tunnel: z.boolean(),
  ipv4: nullableText(64, /^[0-9.]+$/),
  ipv6: nullableText(64, /^[0-9a-fA-F:]+$/),
  colo: nullableText(8, /^[A-Z]+$/),
  loc: nullableText(4, /^[A-Z]+$/),
});

export function privacyFromStatusFile(raw: string | null, now: number): PrivacyStatus {
  const unknown: PrivacyStatus = { mode: 'warp', state: 'unknown', checkedAt: null, tunnel: null };
  if (raw === null) return unknown;
  let parsed: z.infer<typeof StatusFile>;
  try {
    parsed = StatusFile.parse(JSON.parse(raw));
  } catch {
    return unknown;
  }
  const checkedAt = Date.parse(parsed.checkedAt);
  const stale = !Number.isFinite(checkedAt) || now - checkedAt > STATUS_STALE_MS;
  return {
    mode: 'warp',
    state: stale ? 'unknown' : parsed.tunnel ? 'protected' : 'down',
    checkedAt: Number.isFinite(checkedAt) ? checkedAt : null,
    tunnel: {
      service: parsed.service,
      ipv4: parsed.ipv4,
      ipv6: parsed.ipv6,
      colo: parsed.colo,
      loc: parsed.loc,
    },
  };
}

export class PrivacyService {
  readonly #mode: PrivacyMode;
  readonly #statusFile: string | null;
  #cache: { at: number; value: PrivacyStatus } | null = null;

  constructor(options: { mode: PrivacyMode; warpStatusFile: string | null }) {
    this.#mode = options.mode;
    this.#statusFile = options.warpStatusFile;
  }

  async status(now = Date.now()): Promise<PrivacyStatus> {
    if (this.#mode === 'none') return { mode: 'none', state: 'exposed', checkedAt: null, tunnel: null };
    if (this.#mode === 'vpn') return { mode: 'vpn', state: 'unknown', checkedAt: null, tunnel: null };
    if (this.#cache && now - this.#cache.at < CACHE_MS) return this.#cache.value;
    let raw: string | null = null;
    if (this.#statusFile) raw = await fs.readFile(this.#statusFile, 'utf8').catch(() => null);
    const value = privacyFromStatusFile(raw, now);
    this.#cache = { at: now, value };
    return value;
  }
}
