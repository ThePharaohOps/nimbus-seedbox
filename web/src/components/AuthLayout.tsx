import { Film, Gauge, Link2, ShieldCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import { useMeta } from '../lib/queries.ts';
import { LogoMark } from './Logo.tsx';

const features = [
  {
    icon: ShieldCheck,
    title: 'Sécurité de bout en bout',
    text: 'Argon2id, double authentification, sessions révocables et journal d’audit.',
  },
  {
    icon: Gauge,
    title: 'Débits en temps réel',
    text: 'Suivez chaque transfert seconde par seconde, depuis n’importe quel appareil.',
  },
  {
    icon: Film,
    title: 'Lecture dans le navigateur',
    text: 'Regardez vos vidéos et écoutez votre musique sans rien télécharger.',
  },
  { icon: Link2, title: 'Partage maîtrisé', text: 'Des liens qui expirent, limités en nombre de téléchargements.' },
];

/** Mise en page des écrans publics : panneau de marque animé + formulaire. */
export function AuthLayout({ children }: { children: ReactNode }) {
  const { data: meta } = useMeta();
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
              Votre seedbox privée, rapide et sous contrôle.
            </h1>
            <p className="mt-5 text-lg text-white/65">
              Téléchargez, partagez et regardez vos contenus depuis un espace qui n’appartient qu’à vous.
            </p>
            <ul className="mt-10 grid gap-5 sm:grid-cols-2">
              {features.map(({ icon: Icon, title, text }) => (
                <li key={title} className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 backdrop-blur-sm">
                  <Icon className="size-5 text-indigo-300" />
                  <p className="mt-3 text-sm font-semibold">{title}</p>
                  <p className="mt-1 text-[13px] leading-relaxed text-white/55">{text}</p>
                </li>
              ))}
            </ul>
          </div>
          <p className="text-xs text-white/40">
            {name} {meta?.version ? `v${meta.version}` : ''} · Auto-hébergé
          </p>
        </div>
      </aside>
      <main className="app-glow relative flex min-h-dvh items-center justify-center px-5 py-12 sm:px-8">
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
