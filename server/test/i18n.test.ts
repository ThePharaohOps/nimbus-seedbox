import { describe, expect, it } from 'vitest';
import { requestLang, translate } from '../src/lib/i18n.ts';

describe('traduction des messages de l’API', () => {
  it('laisse les messages inchangés en français', () => {
    expect(translate('Chemin requis', 'fr')).toBe('Chemin requis');
  });

  it('traduit les messages connus en anglais', () => {
    expect(translate('Identifiant ou mot de passe incorrect', 'en')).toBe('Incorrect username or password');
    expect(translate('Ce lien de partage n’existe pas ou a expiré', 'en')).toBe(
      'This share link does not exist or has expired',
    );
  });

  it('conserve la partie variable des messages composés', () => {
    expect(translate('Trop de tentatives. Réessayez dans 1 minute.', 'en')).toBe(
      'Too many attempts. Try again in 1 minute.',
    );
    expect(translate('Trop de tentatives. Réessayez dans 5 minutes.', 'en')).toBe(
      'Too many attempts. Try again in 5 minutes.',
    );
    expect(translate('« film.torrent » n’est pas un fichier .torrent valide', 'en')).toBe(
      '“film.torrent” is not a valid .torrent file',
    );
    expect(
      translate('Lien magnet refusé, tracker « udp://127.0.0.1:80 » : adresse locale ou privée refusée', 'en'),
    ).toBe('Magnet link refused, tracker “udp://127.0.0.1:80”: local or private address refused');
    expect(translate('Chemin requis (path)', 'en')).toBe('Path required (path)');
  });

  it('garde le français pour un message inconnu', () => {
    expect(translate('Message sans traduction', 'en')).toBe('Message sans traduction');
  });

  it('lit la langue dans l’en-tête X-Nimbus-Lang (français par défaut)', () => {
    expect(requestLang({ 'x-nimbus-lang': 'en' })).toBe('en');
    expect(requestLang({ 'x-nimbus-lang': 'de' })).toBe('fr');
    expect(requestLang({})).toBe('fr');
  });
});
