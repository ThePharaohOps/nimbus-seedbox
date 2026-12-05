import { describe, expect, it } from 'vitest';
import { isPublicAddress, magnetSourcesError, trackerUrlError } from '../src/lib/trackers.ts';

describe('validation des URL de trackers', () => {
  it.each([
    'udp://tracker.opentrackr.org:1337/announce',
    'https://tracker.example.org/announce/0123456789abcdef0123456789abcdef',
    'http://tracker.example.org:6969/announce?passkey=abc',
    'wss://tracker.webtorrent.dev',
    'http://93.184.215.14:6969/announce',
    'udp://[2001:db8::1]:6969/announce',
  ])('accepte %s', (url) => {
    expect(trackerUrlError(url)).toBeNull();
  });

  it.each([
    ['http://127.0.0.1/announce', 'adresse locale'],
    ['http://2130706433/announce', 'adresse locale'],
    ['udp://127.1:6969/announce', 'adresse locale'],
    ['udp://0x7f.0.0.1:6969/announce', 'adresse locale'],
    ['http://10.0.0.5/announce', 'adresse locale'],
    ['http://172.21.0.1:3000/announce', 'adresse locale'],
    ['http://192.168.1.10/announce', 'adresse locale'],
    ['http://169.254.169.254/latest/meta-data', 'adresse locale'],
    ['http://100.64.1.1/announce', 'adresse locale'],
    ['udp://[::1]:6969/announce', 'adresse locale'],
    ['udp://[::ffff:127.0.0.1]:6969/announce', 'adresse locale'],
    ['http://[fd00::1]/announce', 'adresse locale'],
    ['http://[fe80::1]/announce', 'adresse locale'],
    ['http://localhost:8080/announce', 'non public'],
    ['http://app:8080/api', 'non public'],
    ['http://qbittorrent:8080/api/v2', 'non public'],
    ['http://nas.local/announce', 'local'],
    ['http://tracker.lan/announce', 'local'],
    ['ftp://tracker.example.org/announce', 'protocole'],
    ['file:///etc/passwd', 'protocole'],
    ['javascript:alert(1)', 'protocole'],
    ['pas une url', 'espace'],
    ['https://a.example.org/x|y', '|'],
    ['', 'vide'],
  ])('refuse %s', (url, reason) => {
    expect(trackerUrlError(url)).toContain(reason);
  });

  it('refuse les URL démesurées', () => {
    expect(trackerUrlError(`https://tracker.example.org/${'a'.repeat(2100)}`)).toContain('trop longue');
  });
});

describe('validation des liens magnet', () => {
  const hash = 'xt=urn:btih:0123456789abcdef0123456789abcdef01234567';

  it('accepte les trackers publics, y compris WebTorrent, et ignore les URN', () => {
    const magnet = `magnet:?${hash}&dn=Test&tr=${encodeURIComponent('udp://tracker.opentrackr.org:1337/announce')}&tr=${encodeURIComponent('wss://tracker.webtorrent.dev')}&xs=urn:btpk:abcdef`;
    expect(magnetSourcesError(magnet)).toBeNull();
  });

  it('refuse un tracker ou une source pointant vers le réseau interne', () => {
    expect(magnetSourcesError(`magnet:?${hash}&tr=${encodeURIComponent('http://172.17.0.1:3000/x')}`)).toContain(
      'tracker',
    );
    expect(magnetSourcesError(`magnet:?${hash}&ws=${encodeURIComponent('http://app:8080/')}`)).toContain('source');
    expect(magnetSourcesError(`magnet:?${hash}&tr=udp%3A%2F%2F127.1%3A6969`)).toContain('adresse locale');
  });
});

describe('adresses publiques (réponses DNS)', () => {
  it.each(['93.184.215.14', '2606:4700:4700::1111', '::ffff:93.184.215.14'])('accepte %s', (address) => {
    expect(isPublicAddress(address)).toBe(true);
  });

  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '::1',
    '::ffff:192.168.1.1',
    '::7f00:1', // IPv4 « compatible »
    '64:ff9b::a00:1', // NAT64 vers 10.0.0.1
    '2002:c0a8:101::1', // 6to4 vers 192.168.1.1
    '2001:0:5ef5:79fd::1', // Teredo
    'fe80::1',
    'pas-une-ip',
  ])('refuse %s', (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });
});
