import { Compass } from 'lucide-react';
import { Link } from 'react-router';
import { buttonClasses } from '../components/ui/button.tsx';
import { EmptyState } from '../components/ui/feedback.tsx';

export function NotFoundPage() {
  return (
    <EmptyState
      className="min-h-[60vh]"
      icon={<Compass />}
      title="Page introuvable"
      description="Cette page n’existe pas ou a été déplacée."
      action={
        <Link to="/" className={buttonClasses('primary')}>
          Retour au tableau de bord
        </Link>
      }
    />
  );
}
