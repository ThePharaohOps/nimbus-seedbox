import { ShieldAlert, ShieldCheck, ShieldQuestionMark, ShieldX } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn.ts';
import { relativeTime } from '../lib/format.ts';
import type { Privacy } from '../lib/types.ts';
import { CopyButton } from './ui/copy.tsx';

type Tone = 'good' | 'warning' | 'critical' | 'neutral';

interface PrivacyView {
  tone: Tone;
  icon: typeof ShieldCheck;
  /** Libellé court (barre latérale). */
  short: string;
  title: string;
  description: string;
}

/** Traduit l'état renvoyé par le serveur en libellés, icône et couleur. */
export function privacyView(privacy: Privacy | undefined): PrivacyView {
  if (!privacy) {
    return {
      tone: 'neutral',
      icon: ShieldQuestionMark,
      short: 'Vérification…',
      title: 'Vérification de la protection…',
      description: '',
    };
  }
  switch (privacy.state) {
    case 'protected':
      return {
        tone: 'good',
        icon: ShieldCheck,
        short: 'IP masquée · WARP',
        title: 'IP masquée par Cloudflare WARP',
        description: 'Les pairs et les trackers voient une adresse Cloudflare, jamais celle du serveur.',
      };
    case 'down':
      return {
        tone: 'warning',
        icon: ShieldAlert,
        short: 'Tunnel WARP coupé',
        title: 'Tunnel WARP coupé',
        description:
          'Le coupe-circuit bloque qBittorrent : transferts suspendus jusqu’au retour du tunnel, sans jamais exposer l’adresse du serveur.',
      };
    case 'exposed':
      return {
        tone: 'critical',
        icon: ShieldX,
        short: 'IP du serveur visible',
        title: 'Adresse du serveur visible',
        description: 'Aucun VPN : les pairs et les trackers voient l’adresse réelle du serveur.',
      };
    default:
      return privacy.mode === 'vpn'
        ? {
            tone: 'neutral',
            icon: ShieldQuestionMark,
            short: 'VPN (non vérifié)',
            title: 'VPN Gluetun',
            description: 'Le trafic passe par Gluetun ; son état n’est pas vérifié par le panneau.',
          }
        : {
            tone: 'warning',
            icon: ShieldQuestionMark,
            short: 'État WARP inconnu',
            title: 'État du tunnel inconnu',
            description:
              'Le tunnel n’a pas été vérifié récemment. Le coupe-circuit reste actif : l’adresse du serveur ne peut pas fuiter.',
          };
  }
}

const iconTone: Record<Tone, string> = {
  good: 'text-good',
  warning: 'text-warning',
  critical: 'text-critical',
  neutral: 'text-ink-3',
};

const blockTone: Record<Tone, string> = {
  good: 'border-good/25 bg-good/8',
  warning: 'border-warning/30 bg-warning/8',
  critical: 'border-critical/25 bg-critical/8',
  neutral: 'border-line bg-surface-2/50',
};

// Principaux centres de données Cloudflare en Europe (codes IATA) ; sinon, le code seul.
const COLO_CITIES: Record<string, string> = {
  CDG: 'Paris',
  MRS: 'Marseille',
  LYS: 'Lyon',
  BOD: 'Bordeaux',
  AMS: 'Amsterdam',
  BRU: 'Bruxelles',
  FRA: 'Francfort',
  DUS: 'Düsseldorf',
  LHR: 'Londres',
  MAN: 'Manchester',
  ZRH: 'Zurich',
  GVA: 'Genève',
  MXP: 'Milan',
  MAD: 'Madrid',
  BCN: 'Barcelone',
  LIS: 'Lisbonne',
  WAW: 'Varsovie',
  VIE: 'Vienne',
};

let regionNames: Intl.DisplayNames | null = null;
function countryName(code: string): string {
  try {
    regionNames ??= new Intl.DisplayNames(['fr'], { type: 'region' });
    return regionNames.of(code) ?? code;
  } catch {
    return code;
  }
}

/** « France · Paris (CDG) » */
export function describeExit(loc: string | null | undefined, colo: string | null | undefined): string | null {
  const parts: string[] = [];
  if (loc) parts.push(countryName(loc));
  if (colo) parts.push(COLO_CITIES[colo] ? `${COLO_CITIES[colo]} (${colo})` : colo);
  return parts.length ? parts.join(' · ') : null;
}

/** Ligne compacte de la barre latérale, visible par tous les utilisateurs. */
export function PrivacyLine({ privacy }: { privacy: Privacy | undefined }) {
  const view = privacyView(privacy);
  const Icon = view.icon;
  const seenAs = privacy?.externalIp?.v4 ?? privacy?.externalIp?.v6;
  const title = [view.title, seenAs ? `Vu par les pairs : ${seenAs}` : null].filter(Boolean).join('\n');
  return (
    <div className="mt-2.5 flex items-center gap-2 border-t border-line pt-2.5 text-[13px]" title={title}>
      <Icon className={cn('size-4 shrink-0', iconTone[view.tone])} aria-hidden />
      <span className="truncate text-ink-2">{view.short}</span>
    </div>
  );
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="shrink-0 text-ink-3">{label}</dt>
      <dd className="flex min-w-0 items-center gap-1 font-medium text-ink">{children}</dd>
    </div>
  );
}

function Address({ value }: { value: string }) {
  return (
    <>
      <span className="truncate font-mono text-[12.5px]" title={value}>
        {value}
      </span>
      <CopyButton value={value} compact label={`Copier l’adresse ${value}`} />
    </>
  );
}

/** Bloc détaillé du tableau de bord (administrateurs : adresses vues par les pairs). */
export function PrivacyCard({ privacy, className }: { privacy: Privacy | undefined; className?: string }) {
  const view = privacyView(privacy);
  const Icon = view.icon;
  const v4 = privacy?.externalIp?.v4 ?? null;
  const v6 = privacy?.externalIp?.v6 ?? null;
  const exit = describeExit(privacy?.tunnel?.loc, privacy?.tunnel?.colo);
  const showDetails = privacy && privacy.mode !== 'vpn';

  return (
    <section className={cn('rounded-xl border p-3.5', blockTone[view.tone], className)} aria-label="Protection de l’IP">
      <div className="flex items-start gap-3">
        <Icon className={cn('mt-0.5 size-5 shrink-0', iconTone[view.tone])} aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-ink">{view.title}</p>
          {view.description && <p className="mt-0.5 text-xs leading-relaxed text-ink-2">{view.description}</p>}
        </div>
      </div>
      {showDetails && (
        <dl className="mt-3 space-y-1.5 border-t border-line/70 pt-3 text-[13px]">
          <DetailRow label="Vue par les pairs">
            {v4 ? <Address value={v4} /> : <span className="text-ink-3">pas encore connue</span>}
          </DetailRow>
          {v6 && (
            <DetailRow label="IPv6">
              <Address value={v6} />
            </DetailRow>
          )}
          {privacy.mode === 'warp' && exit && <DetailRow label="Sortie Cloudflare">{exit}</DetailRow>}
          {privacy.mode === 'warp' && privacy.checkedAt && (
            <DetailRow label="Vérifié">{relativeTime(privacy.checkedAt)}</DetailRow>
          )}
        </dl>
      )}
    </section>
  );
}
