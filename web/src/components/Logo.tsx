import logoMark from '../assets/logo-mark.png';
import { cn } from '../lib/cn.ts';

/**
 * Pictogramme Nimbus (nuage + flèche), détouré depuis le logo officiel et posé sur une
 * tuile sombre aux couleurs du logo : la flèche blanche reste lisible en thème clair.
 */
export function LogoMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-[28%] bg-[#24282d] shadow-[0_1px_2px_rgb(0_0_0/0.25)] ring-1 ring-inset ring-white/10',
        className,
      )}
      aria-hidden
    >
      <img src={logoMark} alt="" className="size-[86%] object-contain" draggable={false} />
    </span>
  );
}

export function Logo({ name, className }: { name: string; className?: string }) {
  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <LogoMark />
      <span className="text-[17px] font-semibold tracking-tight text-ink">{name}</span>
    </div>
  );
}
