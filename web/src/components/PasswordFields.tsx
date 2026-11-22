import { cn } from '../lib/cn.ts';

/** Estimation simple de la robustesse (longueur d'abord, variété ensuite). */
export function passwordScore(password: string, username = ''): 0 | 1 | 2 | 3 | 4 {
  if (password.length < 10) return password.length === 0 ? 0 : 1;
  let score = 1;
  if (password.length >= 14) score++;
  if (password.length >= 18) score++;
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length;
  if (classes >= 3) score++;
  if (username && password.toLowerCase().includes(username.toLowerCase())) score = 1;
  if (new Set(password).size < 5) score = 1;
  return Math.min(4, score) as 0 | 1 | 2 | 3 | 4;
}

const LEVELS = [
  { label: '', color: '' },
  { label: 'Trop faible', color: 'bg-critical' },
  { label: 'Correct', color: 'bg-serious' },
  { label: 'Bon', color: 'bg-warning' },
  { label: 'Excellent', color: 'bg-good' },
];

export function PasswordStrength({ password, username }: { password: string; username?: string }) {
  const score = passwordScore(password, username);
  const level = LEVELS[score]!;
  return (
    <div className="space-y-1.5" aria-live="polite">
      <div className="flex gap-1" aria-hidden>
        {[1, 2, 3, 4].map((i) => (
          <span
            key={i}
            className={cn('h-1 flex-1 rounded-full transition-colors', i <= score ? level.color : 'bg-surface-3')}
          />
        ))}
      </div>
      <p className="text-xs text-ink-3">
        {score === 0 ? (
          '10 caractères minimum. Une phrase de passe est idéale.'
        ) : (
          <>
            Robustesse : <span className="font-medium text-ink-2">{level.label}</span>
          </>
        )}
      </p>
    </div>
  );
}

/** Génère un mot de passe aléatoire robuste (Web Crypto). */
export function generatePassword(length = 20): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789-_';
  const values = crypto.getRandomValues(new Uint32Array(length));
  return [...values].map((v) => alphabet[v % alphabet.length]).join('');
}
