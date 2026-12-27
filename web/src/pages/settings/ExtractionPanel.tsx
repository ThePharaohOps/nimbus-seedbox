import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Banner, Skeleton } from '../../components/ui/feedback.tsx';
import { Switch } from '../../components/ui/form.tsx';
import { Panel } from '../../components/ui/panel.tsx';
import { useToast } from '../../components/ui/toast.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { defineMessages, useMessages } from '../../lib/i18n.tsx';
import { queryKeys } from '../../lib/queries.ts';

const messages = defineMessages({
  fr: {
    title: 'Archives',
    text: 'Extraction des archives RAR, ZIP, 7z et TAR. L’archive reste en place et le torrent continue d’être partagé.',
    auto: 'Extraire à la fin du téléchargement',
    autoText: 'Pour tous les comptes. Les fichiers extraits comptent dans le quota de chacun.',
    unavailable: '7-Zip n’est pas installé sur ce serveur : l’extraction est désactivée.',
    failed: 'Enregistrement impossible',
  },
  en: {
    title: 'Archives',
    text: 'Extraction of RAR, ZIP, 7z and TAR archives. The archive stays in place and the torrent keeps seeding.',
    auto: 'Extract when a download completes',
    autoText: 'For every account. Extracted files count towards each user’s quota.',
    unavailable: '7-Zip is not installed on this server: extraction is disabled.',
    failed: 'Could not save',
  },
});

export function ExtractionPanel() {
  const t = useMessages(messages);
  const toast = useToast();
  const queryClient = useQueryClient();
  const { data } = useQuery({ queryKey: queryKeys.extractionSettings, queryFn: api.extractionSettings });

  const save = async (auto: boolean) => {
    try {
      await api.saveExtractionSettings({ auto });
    } catch (error) {
      toast.error(t.failed, error instanceof ApiError ? error.message : undefined);
    }
    void queryClient.invalidateQueries({ queryKey: queryKeys.extractionSettings });
  };

  return (
    <Panel title={t.title} description={t.text}>
      {!data ? (
        <Skeleton className="h-12" />
      ) : data.available ? (
        <Switch
          checked={data.settings.auto}
          onChange={(auto) => void save(auto)}
          label={t.auto}
          description={t.autoText}
        />
      ) : (
        <Banner tone="warning">{t.unavailable}</Banner>
      )}
    </Panel>
  );
}
