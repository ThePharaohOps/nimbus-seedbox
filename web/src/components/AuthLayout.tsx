import { Film, Gauge, Link2, ShieldCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import { defineMessages, useMessages } from '../lib/i18n.tsx';
import { useMeta } from '../lib/queries.ts';
import { LanguageSwitch } from './LanguageSwitch.tsx';
import { LogoMark } from './Logo.tsx';

const icons = [ShieldCheck, Gauge, Film, Link2];

const messages = defineMessages({
  fr: {
    headline: 'Votre seedbox privée, rapide et sous contrôle.',
    tagline: 'Téléchargez, partagez et regardez vos contenus depuis un espace qui n’appartient qu’à vous.',
    selfHosted: 'Auto-hébergé',
    features: [
      {
        title: 'Sécurité de bout en bout',
        text: 'Argon2id, passkeys, double authentification, sessions révocables et journal d’audit.',
      },
      {
        title: 'Débits en temps réel',
        text: 'Suivez chaque transfert seconde par seconde, depuis n’importe quel appareil.',
      },
      {
        title: 'Lecture dans le navigateur',
        text: 'Regardez vos vidéos et écoutez votre musique sans rien télécharger.',
      },
      { title: 'Partage maîtrisé', text: 'Des liens qui expirent, limités en nombre de téléchargements.' },
    ],
  },
  en: {
    headline: 'Your private seedbox, fast and under control.',
    tagline: 'Download, share and watch your content from a space that belongs to you alone.',
    selfHosted: 'Self-hosted',
    features: [
      {
        title: 'End-to-end security',
        text: 'Argon2id, passkeys, two-factor authentication, revocable sessions and an audit log.',
      },
      {
        title: 'Real-time transfer rates',
        text: 'Follow every transfer second by second, from any device.',
      },
      {
        title: 'In-browser playback',
        text: 'Watch your videos and listen to your music without downloading anything.',
      },
      { title: 'Controlled sharing', text: 'Links that expire, with a limited number of downloads.' },
    ],
  },
});

/** Mise en page des écrans publics : panneau de marque animé + formulaire. */
export function AuthLayout({ children }: { children: ReactNode }) {
  const { data: meta } = useMeta();
  const t = useMessages(messages);
  const name = meta?.name ?? 'Nimbus';
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
      <aside className="relative hidden overflow-hidden bg-[#08090c] text-white lg:flex lg:flex-col">
        <div className="aurora" aria-hidden />
        <div className="grid-pattern absolute inset-0" aria-hidden />
        <div className="relative flex flex-1 flex-col justify-between p-12 xl:p-16">
          <div className="flex items-center gap-3">
            <LogoMark className="size-9" />
            <span className="text-lg font-semibold tracking-tight">{name}</span>
          </div>
          <div className="max-w-lg">
            <h1 className="text-4xl font-semibold leading-[1.1] tracking-tight text-balance xl:text-5xl">
              {t.headline}
            </h1>
            <p className="mt-5 text-lg text-white/65">{t.tagline}</p>
            <ul className="mt-10 grid gap-5 sm:grid-cols-2">
              {t.features.map(({ title, text }, i) => {
                const Icon = icons[i] ?? ShieldCheck;
                return (
                  <li key={title} className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 backdrop-blur-sm">
                    <Icon className="size-5 text-indigo-300" />
                    <p className="mt-3 text-sm font-semibold">{title}</p>
                    <p className="mt-1 text-[13px] leading-relaxed text-white/55">{text}</p>
                  </li>
                );
              })}
            </ul>
          </div>
          <p className="text-xs text-white/40">
            {name} {meta?.version ? `v${meta.version}` : ''} · {t.selfHosted}
          </p>
        </div>
      </aside>
      <main className="app-glow relative flex min-h-dvh items-center justify-center px-5 py-12 sm:px-8">
        <LanguageSwitch className="absolute right-4 top-4 sm:right-6 sm:top-6" />
        <div className="w-full max-w-[380px]">
          <div className="mb-10 flex items-center gap-3 lg:hidden">
            <LogoMark className="size-9" />
            <span className="text-lg font-semibold tracking-tight">{name}</span>
          </div>
          {children}
        </div>
      </main>
    </div>
  );
}
