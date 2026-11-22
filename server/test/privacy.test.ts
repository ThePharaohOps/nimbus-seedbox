import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PrivacyService, STATUS_STALE_MS, privacyFromStatusFile } from '../src/services/privacy.ts';

const NOW = Date.parse('2026-11-22T22:00:00Z');

function statusJson(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    version: 1,
    checkedAt: '2026-11-22T21:59:40Z',
    service: 'Connected',
    tunnel: true,
    ipv4: '104.28.216.28',
    ipv6: '2a09:bac5:3452:26b4::3db:46',
    colo: 'CDG',
    loc: 'FR',
    ...overrides,
  });
}

describe('confidentialité (état du tunnel WARP)', () => {
  it('tunnel actif et récent : protégé', () => {
    const status = privacyFromStatusFile(statusJson(), NOW);
    expect(status.state).toBe('protected');
    expect(status.tunnel?.ipv4).toBe('104.28.216.28');
    expect(status.tunnel?.colo).toBe('CDG');
    expect(status.checkedAt).toBe(Date.parse('2026-11-22T21:59:40Z'));
  });

  it('tunnel coupé : « down » (le coupe-circuit bloque, rien ne fuit)', () => {
    const status = privacyFromStatusFile(statusJson({ tunnel: false, service: 'Disconnected', ipv4: null }), NOW);
    expect(status.state).toBe('down');
    expect(status.tunnel?.ipv4).toBeNull();
  });

  it('fichier trop ancien, absent ou invalide : état inconnu', () => {
    const old = new Date(NOW - STATUS_STALE_MS - 1000).toISOString();
    expect(privacyFromStatusFile(statusJson({ checkedAt: old }), NOW).state).toBe('unknown');
    expect(privacyFromStatusFile(null, NOW).state).toBe('unknown');
    expect(privacyFromStatusFile('{pas du json', NOW).state).toBe('unknown');
    expect(privacyFromStatusFile(statusJson({ version: 2 }), NOW).state).toBe('unknown');
  });

  it('refuse les valeurs hors liste blanche (aucune injection possible dans l’interface)', () => {
    expect(privacyFromStatusFile(statusJson({ ipv4: '<script>' }), NOW).state).toBe('unknown');
    expect(privacyFromStatusFile(statusJson({ colo: 'cdg"' }), NOW).state).toBe('unknown');
  });

  it('modes sans fichier : aucun VPN = exposé, Gluetun = non surveillé', async () => {
    expect((await new PrivacyService({ mode: 'none', warpStatusFile: null }).status()).state).toBe('exposed');
    expect((await new PrivacyService({ mode: 'vpn', warpStatusFile: null }).status()).state).toBe('unknown');
  });

  it('lit le fichier d’état écrit par le conteneur WARP', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nimbus-privacy-'));
    const file = path.join(dir, 'status.json');
    fs.writeFileSync(file, statusJson());
    const service = new PrivacyService({ mode: 'warp', warpStatusFile: file });
    expect((await service.status(NOW)).state).toBe('protected');
    expect((await new PrivacyService({ mode: 'warp', warpStatusFile: path.join(dir, 'absent') }).status()).state).toBe(
      'unknown',
    );
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
