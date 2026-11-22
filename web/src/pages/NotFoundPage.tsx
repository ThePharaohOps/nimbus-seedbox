import { Compass } from 'lucide-react';
import { Link } from 'react-router';
import { buttonClasses } from '../components/ui/button.tsx';
import { EmptyState } from '../components/ui/feedback.tsx';
import { defineMessages, useMessages } from '../lib/i18n.tsx';

const messages = defineMessages({
  fr: {
    title: 'Page introuvable',
    text: 'Cette page n’existe pas ou a été déplacée.',
    back: 'Retour au tableau de bord',
  },
  en: {
    title: 'Page not found',
    text: 'This page does not exist or has been moved.',
    back: 'Back to the dashboard',
  },
});

export function NotFoundPage() {
  const t = useMessages(messages);
  return (
    <EmptyState
      className="min-h-[60vh]"
      icon={<Compass />}
      title={t.title}
      description={t.text}
      action={
        <Link to="/" className={buttonClasses('primary')}>
          {t.back}
        </Link>
      }
    />
  );
}
