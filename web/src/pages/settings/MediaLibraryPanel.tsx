import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PlugZap, Save } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '../../components/ui/button.tsx';
import { Banner, Skeleton } from '../../components/ui/feedback.tsx';
import { Field, Input, PasswordInput, Select } from '../../components/ui/form.tsx';
import { Panel } from '../../components/ui/panel.tsx';
import { useToast } from '../../components/ui/toast.tsx';
import { ApiError, api } from '../../lib/api.ts';
import { relativeTime } from '../../lib/format.ts';
import { defineMessages, useMessages } from '../../lib/i18n.tsx';
import { commonMessages } from '../../lib/messages.ts';
import { queryKeys } from '../../lib/queries.ts';
import type { LibraryKind, LibraryStatus } from '../../lib/types.ts';

const messages = defineMessages({
  fr: {
    title: 'Jellyfin ou Plex',
    text: 'Votre bibliothèque se met à jour toute seule dès qu’un téléchargement se termine.',
    server: 'Serveur multimédia',
    none: 'Aucun',
    url: 'Adresse',
    urlHint: 'Telle que Nimbus peut la joindre, par exemple avec l’adresse IP du serveur.',
    token: { jellyfin: 'Clé d’API Jellyfin', plex: 'Jeton Plex (X-Plex-Token)' } satisfies Record<LibraryKind, string>,
    tokenHint: {
      jellyfin: 'Tableau de bord Jellyfin › Clés d’API › « + ».',
      plex: 'Voir « Finding an authentication token » dans l’aide de Plex.',
    } satisfies Record<LibraryKind, string>,
    keepToken: 'Enregistrée : laisser vide pour la garder',
    folders: 'Votre serveur multimédia doit avoir accès au dossier des téléchargements de Nimbus.',
    test: 'Tester',
    connected: (server: string) => `Connecté à ${server}`,
    saved: 'Réglages enregistrés',
    testFailed: 'Test impossible',
    saveFailed: 'Enregistrement impossible',
    lastOk: (when: string) => `Dernière mise à jour ${when}.`,
    lastFailed: (when: string, reason: string) => `Dernière mise à jour en échec ${when} : ${reason}.`,
  },
  en: {
    title: 'Jellyfin or Plex',
    text: 'Your library refreshes by itself as soon as a download completes.',
    server: 'Media server',
    none: 'None',
    url: 'Address',
    urlHint: 'As Nimbus can reach it, for example with the server’s IP address.',
    token: { jellyfin: 'Jellyfin API key', plex: 'Plex token (X-Plex-Token)' },
    tokenHint: {
      jellyfin: 'Jellyfin dashboard › API Keys › “+”.',
      plex: 'See “Finding an authentication token” in the Plex help.',
    },
    keepToken: 'Saved: leave empty to keep it',
    folders: 'Your media server must have access to the Nimbus downloads folder.',
    test: 'Test',
    connected: (server: string) => `Connected to ${server}`,
    saved: 'Settings saved',
    testFailed: 'Test failed',
    saveFailed: 'Could not save',
    lastOk: (when: string) => `Last refresh ${when}.`,
    lastFailed: (when: string, reason: string) => `Last refresh failed ${when}: ${reason}.`,
  },
});

const DEFAULT_URL: Record<LibraryKind, string> = {
  jellyfin: 'http://192.168.1.10:8096',
  plex: 'http://192.168.1.10:32400',
};

export function MediaLibraryPanel() {
  const t = useMessages(messages);
  const { data } = useQuery({ queryKey: queryKeys.mediaLibrary, queryFn: api.mediaLibrary });
  return (
    <Panel title={t.title} description={t.text}>
      {data ? <LibraryForm library={data.library} /> : <Skeleton className="h-24" />}
    </Panel>
  );
}

function LibraryForm({ library }: { library: LibraryStatus }) {
  const t = useMessages(messages);
  const c = useMessages(commonMessages);
  const toast = useToast();
  const queryClient = useQueryClient();
  const [kind, setKind] = useState(library.kind);
  const [url, setUrl] = useState(library.url);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState<'test' | 'save' | null>(null);

  useEffect(() => {
    setKind(library.kind);
    setUrl(library.url);
    setToken('');
  }, [library.kind, library.url]);

  // La clé enregistrée ne sert que pour le serveur auquel elle appartient.
  const tokenKept = library.hasToken && library.kind === kind && library.url === url.trim().replace(/\/+$/, '');
  const complete = kind === null || (url.trim() !== '' && (token.trim() !== '' || tokenKept));

  const run = async (action: 'test' | 'save') => {
    setBusy(action);
    try {
      if (action === 'test') {
        const { server } = await api.testMediaLibrary({ kind, url, token });
        toast.success(t.connected(server));
      } else {
        await api.saveMediaLibrary({ kind, url, token });
        setToken('');
        toast.success(t.saved);
        void queryClient.invalidateQueries({ queryKey: queryKeys.mediaLibrary });
      }
    } catch (error) {
      const title = action === 'test' ? t.testFailed : t.saveFailed;
      toast.error(title, error instanceof ApiError ? error.message : undefined);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t.server}>
          {(id) => (
            <Select
              id={id}
              value={kind ?? ''}
              onChange={(e) => setKind((e.target.value || null) as LibraryKind | null)}
            >
              <option value="">{t.none}</option>
              <option value="jellyfin">Jellyfin</option>
              <option value="plex">Plex</option>
            </Select>
          )}
        </Field>
        {kind && (
          <>
            <Field label={t.url} hint={t.urlHint}>
              {(id, describedBy) => (
                <Input
                  id={id}
                  type="url"
                  aria-describedby={describedBy}
                  value={url}
                  placeholder={DEFAULT_URL[kind]}
                  onChange={(e) => setUrl(e.target.value)}
                />
              )}
            </Field>
            <Field label={t.token[kind]} hint={t.tokenHint[kind]} className="sm:col-span-2">
              {(id, describedBy) => (
                <PasswordInput
                  id={id}
                  aria-describedby={describedBy}
                  value={token}
                  autoComplete="off"
                  placeholder={tokenKept ? t.keepToken : undefined}
                  onChange={(e) => setToken(e.target.value)}
                />
              )}
            </Field>
          </>
        )}
      </div>
      {kind && <p className="text-[13px] text-ink-3">{t.folders}</p>}
      {library.last &&
        (library.last.error ? (
          <Banner tone="warning">{t.lastFailed(relativeTime(library.last.at), library.last.error)}</Banner>
        ) : (
          <p className="text-[13px] text-ink-3">{t.lastOk(relativeTime(library.last.at))}</p>
        ))}
      <div className="flex justify-end gap-2">
        {kind && (
          <Button
            icon={<PlugZap className="size-4" />}
            onClick={() => void run('test')}
            loading={busy === 'test'}
            disabled={!complete || busy !== null}
          >
            {t.test}
          </Button>
        )}
        <Button
          variant="primary"
          icon={<Save className="size-4" />}
          onClick={() => void run('save')}
          loading={busy === 'save'}
          disabled={!complete || busy !== null}
        >
          {c.save}
        </Button>
      </div>
    </div>
  );
}
