/**
 * Manifeste de l'application installable (PWA). Servi par le serveur plutôt qu'en fichier
 * statique pour reprendre le nom configuré (APP_NAME, marque blanche).
 *
 * - protocol_handlers : une fois l'appli installée, les liens magnet l'ouvrent directement.
 * - share_target : sur mobile, « Partager » un lien magnet vers l'appli l'ajoute.
 * Dans les deux cas l'interface pré-remplit la fenêtre d'ajout : rien n'est ajouté sans
 * confirmation de l'utilisateur.
 */
export function webManifest(appName: string) {
  return {
    id: '/',
    name: appName,
    short_name: appName.slice(0, 12),
    description: 'Private seedbox · Seedbox privée',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    background_color: '#0a0b0d',
    theme_color: '#0a0b0d',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    protocol_handlers: [{ protocol: 'magnet', url: '/torrents?magnet=%s' }],
    share_target: {
      action: '/torrents',
      method: 'GET',
      params: { title: 'shared_title', text: 'shared_text', url: 'shared_url' },
    },
  };
}
