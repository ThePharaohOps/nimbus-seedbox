import { useQuery } from '@tanstack/react-query';
import { CheckCircle2, Download, FilePlus2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApiError, api, fileUrl } from '../../lib/api.ts';
import { defineMessages, useMessages } from '../../lib/i18n.tsx';
import { commonMessages } from '../../lib/messages.ts';
import { Button, buttonClasses } from '../ui/button.tsx';
import { Banner, Meter } from '../ui/feedback.tsx';
import { Field, Input, Switch, Textarea } from '../ui/form.tsx';
import { Modal } from '../ui/modal.tsx';

const messages = defineMessages({
  fr: {
    title: 'Créer un .torrent',
    text: (name: string) => `À partir de « ${name} », pour le partager depuis la seedbox.`,
    trackers: 'Trackers',
    trackersHint: 'Une adresse d’annonce par ligne (facultatif pour un torrent public : DHT et PeX suffisent).',
    private: 'Torrent privé',
    privateText: 'Pour un tracker privé : ni DHT, ni PeX, ni découverte locale.',
    comment: 'Commentaire',
    seed: 'Partager tout de suite',
    seedText: 'Le torrent est ajouté à vos torrents et partagé depuis ces fichiers, après vérification.',
    create: 'Créer',
    failed: 'Création impossible',
    queued: 'En attente de qBittorrent…',
    running: (n: number) => `Création en cours… ${n} %`,
    done: 'Le .torrent est prêt',
    seeding: 'Il est aussi partagé depuis vos torrents.',
    seedFailed: (reason: string) => `Partage impossible : ${reason}`,
    downloadTorrent: 'Télécharger le .torrent',
    keptHint: 'Téléchargeable pendant une heure.',
  },
  en: {
    title: 'Create a .torrent',
    text: (name: string) => `From “${name}”, to share it from the seedbox.`,
    trackers: 'Trackers',
    trackersHint: 'One announce URL per line (optional for a public torrent: DHT and PeX are enough).',
    private: 'Private torrent',
    privateText: 'For a private tracker: no DHT, PeX or local discovery.',
    comment: 'Comment',
    seed: 'Start seeding now',
    seedText: 'The torrent is added to your torrents and seeded from these files, after checking.',
    create: 'Create',
    failed: 'Could not create',
    queued: 'Waiting for qBittorrent…',
    running: (n: number) => `Creating… ${n}%`,
    done: 'The .torrent is ready',
    seeding: 'It is also being seeded from your torrents.',
    seedFailed: (reason: string) => `Could not seed: ${reason}`,
    downloadTorrent: 'Download the .torrent',
    keptHint: 'Available for one hour.',
  },
});

export function CreateTorrentDialog({
  target,
  onClose,
}: {
  target: { path: string; name: string } | null;
  onClose: () => void;
}) {
  const t = useMessages(messages);
  const c = useMessages(commonMessages);
  const [trackers, setTrackers] = useState('');
  const [isPrivate, setPrivate] = useState(false);
  const [comment, setComment] = useState('');
  const [seed, setSeed] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    setTrackers('');
    setPrivate(false);
    setComment('');
    setSeed(true);
    setError(null);
    setJobId(null);
  }, [target]);

  // Suivi de la création : interrogé chaque seconde jusqu'à la fin.
  const { data } = useQuery({
    queryKey: ['torrent-creation', jobId],
    queryFn: () => api.torrentCreation(jobId!),
    enabled: jobId !== null,
    refetchInterval: (query) => {
      const state = query.state.data?.job.state;
      return state === 'done' || state === 'failed' ? false : 1000;
    },
  });
  const job = data?.job;
  const working = jobId !== null && job?.state !== 'done' && job?.state !== 'failed';

  const submit = async () => {
    if (!target) return;
    setBusy(true);
    setError(null);
    try {
      const { job: created } = await api.createTorrent({
        path: target.path,
        private: isPrivate,
        trackers: trackers
          .split('\n')
          .map((line) => line.trim())
          .filter(Boolean),
        comment: comment.trim(),
        seed,
      });
      setJobId(created.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t.failed);
    } finally {
      setBusy(false);
    }
  };

  const footer = jobId ? (
    <>
      <Button variant="ghost" onClick={onClose}>
        {c.close}
      </Button>
      {job?.state === 'done' && (
        <a href={fileUrl.createdTorrent(job.id)} download className={buttonClasses('primary')}>
          <Download className="size-4" />
          {t.downloadTorrent}
        </a>
      )}
    </>
  ) : (
    <>
      <Button variant="ghost" onClick={onClose} disabled={busy}>
        {c.cancel}
      </Button>
      <Button variant="primary" onClick={submit} loading={busy}>
        {t.create}
      </Button>
    </>
  );

  return (
    <Modal
      open={target !== null}
      onClose={onClose}
      locked={busy}
      icon={<FilePlus2 />}
      title={t.title}
      description={target ? t.text(target.name) : undefined}
      footer={footer}
    >
      {jobId ? (
        <div className="space-y-4">
          {job?.state === 'failed' ? (
            <Banner tone="critical" title={t.failed}>
              {job.error}
            </Banner>
          ) : job?.state === 'done' ? (
            <>
              <Banner tone="good" title={t.done}>
                {t.keptHint}
              </Banner>
              {job.seed &&
                (job.seedError ? (
                  <Banner tone="warning">{t.seedFailed(job.seedError)}</Banner>
                ) : (
                  <p className="flex items-center gap-2 text-sm text-ink-2">
                    <CheckCircle2 className="size-4 text-good" />
                    {t.seeding}
                  </p>
                ))}
            </>
          ) : (
            <div className="space-y-2">
              <p className="text-sm text-ink-2">
                {working && job?.state === 'running' ? t.running(job.progress) : t.queued}
              </p>
              <Meter value={(job?.progress ?? 0) / 100} tone="brand" label={t.title} />
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {error && <Banner tone="critical">{error}</Banner>}
          <Field label={t.trackers} hint={t.trackersHint}>
            {(id, describedBy) => (
              <Textarea
                id={id}
                aria-describedby={describedBy}
                rows={3}
                value={trackers}
                onChange={(e) => setTrackers(e.target.value)}
                placeholder="https://tracker.example.org/announce"
                spellCheck={false}
                className="font-mono text-[13px]"
              />
            )}
          </Field>
          <Field label={t.comment}>
            {(id) => <Input id={id} value={comment} maxLength={500} onChange={(e) => setComment(e.target.value)} />}
          </Field>
          <Switch checked={isPrivate} onChange={setPrivate} label={t.private} description={t.privateText} />
          <Switch checked={seed} onChange={setSeed} label={t.seed} description={t.seedText} />
        </div>
      )}
    </Modal>
  );
}
