import { ShieldAlert, ShieldCheck, ShieldQuestionMark, ShieldX } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn.ts';
import { relativeTime } from '../lib/format.ts';
import { defineMessages, getLang, messagesFor, useMessages } from '../lib/i18n.tsx';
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

const messages = defineMessages({
  fr: {
    checkingShort: 'Vérification…',
    checkingTitle: 'Vérification de la protection…',
    protectedShort: 'IP masquée · WARP',
    protectedTitle: 'IP masquée par Cloudflare WARP',
    protectedText: 'Les pairs et les trackers voient une adresse Cloudflare, jamais celle du serveur.',
    downTitle: 'Tunnel WARP coupé',
    downText:
      'Le coupe-circuit bloque qBittorrent : transferts suspendus jusqu’au retour du tunnel, sans jamais exposer l’adresse du serveur.',
    exposedShort: 'IP du serveur visible',
    exposedTitle: 'Adresse du serveur visible',
    exposedText: 'Aucun VPN : les pairs et les trackers voient l’adresse réelle du serveur.',
    vpnShort: 'VPN (non vérifié)',
    vpnTitle: 'VPN Gluetun',
    vpnText: 'Le trafic passe par Gluetun ; son état n’est pas vérifié par le panneau.',
    unknownShort: 'État WARP inconnu',
    unknownTitle: 'État du tunnel inconnu',
    unknownText:
      'Le tunnel n’a pas été vérifié récemment. Le coupe-circuit reste actif : l’adresse du serveur ne peut pas fuiter.',
    seenBy: (ip: string) => `Vu par les pairs : ${ip}`,
    copyAddress: (ip: string) => `Copier l’adresse ${ip}`,
    section: 'Protection de l’IP',
    seenByPeers: 'Vue par les pairs',
    notKnownYet: 'pas encore connue',
    cloudflareExit: 'Sortie Cloudflare',
    checked: 'Vérifié',
    cities: {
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
    } as Record<string, string>,
  },
  en: {
    checkingShort: 'Checking…',
    checkingTitle: 'Checking protection…',
    protectedShort: 'IP masked · WARP',
    protectedTitle: 'IP masked by Cloudflare WARP',
    protectedText: 'Peers and trackers see a Cloudflare address, never the server’s.',
    downTitle: 'WARP tunnel down',
    downText:
      'The kill-switch blocks qBittorrent: transfers are paused until the tunnel is back, without ever exposing the server’s address.',
    exposedShort: 'Server IP visible',
    exposedTitle: 'Server address visible',
    exposedText: 'No VPN: peers and trackers see the server’s real address.',
    vpnShort: 'VPN (not verified)',
    vpnTitle: 'Gluetun VPN',
    vpnText: 'Traffic goes through Gluetun; its status is not verified by the panel.',
    unknownShort: 'WARP status unknown',
    unknownTitle: 'Tunnel status unknown',
    unknownText:
      'The tunnel has not been checked recently. The kill-switch stays active: the server’s address cannot leak.',
    seenBy: (ip: string) => `Seen by peers: ${ip}`,
    copyAddress: (ip: string) => `Copy address ${ip}`,
    section: 'IP protection',
    seenByPeers: 'Seen by peers',
    notKnownYet: 'not known yet',
    cloudflareExit: 'Cloudflare exit',
    checked: 'Checked',
    cities: {
      CDG: 'Paris',
      MRS: 'Marseille',
      LYS: 'Lyon',
      BOD: 'Bordeaux',
      AMS: 'Amsterdam',
      BRU: 'Brussels',
      FRA: 'Frankfurt',
      DUS: 'Düsseldorf',
      LHR: 'London',
      MAN: 'Manchester',
      ZRH: 'Zurich',
      GVA: 'Geneva',
      MXP: 'Milan',
      MAD: 'Madrid',
      BCN: 'Barcelona',
      LIS: 'Lisbon',
      WAW: 'Warsaw',
      VIE: 'Vienna',
    },
  },
});

/** Traduit l'état renvoyé par le serveur en libellés, icône et couleur. */
export function privacyView(privacy: Privacy | undefined): PrivacyView {
  const t = messagesFor(messages);
  if (!privacy) {
    return {
      tone: 'neutral',
      icon: ShieldQuestionMark,
      short: t.checkingShort,
      title: t.checkingTitle,
      description: '',
    };
  }
  switch (privacy.state) {
    case 'protected':
      return {
        tone: 'good',
        icon: ShieldCheck,
        short: t.protectedShort,
        title: t.protectedTitle,
        description: t.protectedText,
      };
    case 'down':
      return { tone: 'warning', icon: ShieldAlert, short: t.downTitle, title: t.downTitle, description: t.downText };
    case 'exposed':
      return {
        tone: 'critical',
        icon: ShieldX,
        short: t.exposedShort,
        title: t.exposedTitle,
        description: t.exposedText,
      };
    default:
      return privacy.mode === 'vpn'
        ? { tone: 'neutral', icon: ShieldQuestionMark, short: t.vpnShort, title: t.vpnTitle, description: t.vpnText }
        : {
            tone: 'warning',
            icon: ShieldQuestionMark,
            short: t.unknownShort,
            title: t.unknownTitle,
            description: t.unknownText,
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

// Principaux centres de données Cloudflare en Europe (codes IATA, dans les messages) ; sinon, le code seul.
const regionNames = new Map<string, Intl.DisplayNames>();
function countryName(code: string): string {
  try {
    const lang = getLang();
    let names = regionNames.get(lang);
    if (!names) {
      names = new Intl.DisplayNames([lang], { type: 'region' });
      regionNames.set(lang, names);
    }
    return names.of(code) ?? code;
  } catch {
    return code;
  }
}

/** « France · Paris (CDG) » */
export function describeExit(loc: string | null | undefined, colo: string | null | undefined): string | null {
  const cities = messagesFor(messages).cities;
  const parts: string[] = [];
  if (loc) parts.push(countryName(loc));
  if (colo) parts.push(cities[colo] ? `${cities[colo]} (${colo})` : colo);
  return parts.length ? parts.join(' · ') : null;
}

/** Ligne compacte de la barre latérale, visible par tous les utilisateurs. */
export function PrivacyLine({ privacy }: { privacy: Privacy | undefined }) {
  const t = useMessages(messages);
  const view = privacyView(privacy);
  const Icon = view.icon;
  const seenAs = privacy?.externalIp?.v4 ?? privacy?.externalIp?.v6;
  const title = [view.title, seenAs ? t.seenBy(seenAs) : null].filter(Boolean).join('\n');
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
  const t = useMessages(messages);
  return (
    <>
      <span className="truncate font-mono text-[12.5px]" title={value}>
        {value}
      </span>
      <CopyButton value={value} compact label={t.copyAddress(value)} />
    </>
  );
}

/** Bloc détaillé du tableau de bord (administrateurs : adresses vues par les pairs). */
export function PrivacyCard({ privacy, className }: { privacy: Privacy | undefined; className?: string }) {
  const t = useMessages(messages);
  const view = privacyView(privacy);
  const Icon = view.icon;
  const v4 = privacy?.externalIp?.v4 ?? null;
  const v6 = privacy?.externalIp?.v6 ?? null;
  const exit = describeExit(privacy?.tunnel?.loc, privacy?.tunnel?.colo);
  const showDetails = privacy && privacy.mode !== 'vpn';

  return (
    <section className={cn('rounded-xl border p-3.5', blockTone[view.tone], className)} aria-label={t.section}>
      <div className="flex items-start gap-3">
        <Icon className={cn('mt-0.5 size-5 shrink-0', iconTone[view.tone])} aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-ink">{view.title}</p>
          {view.description && <p className="mt-0.5 text-xs leading-relaxed text-ink-2">{view.description}</p>}
        </div>
      </div>
      {showDetails && (
        <dl className="mt-3 space-y-1.5 border-t border-line/70 pt-3 text-[13px]">
          <DetailRow label={t.seenByPeers}>
            {v4 ? <Address value={v4} /> : <span className="text-ink-3">{t.notKnownYet}</span>}
          </DetailRow>
          {v6 && (
            <DetailRow label="IPv6">
              <Address value={v6} />
            </DetailRow>
          )}
          {privacy.mode === 'warp' && exit && <DetailRow label={t.cloudflareExit}>{exit}</DetailRow>}
          {privacy.mode === 'warp' && privacy.checkedAt && (
            <DetailRow label={t.checked}>{relativeTime(privacy.checkedAt)}</DetailRow>
          )}
        </dl>
      )}
    </section>
  );
}
