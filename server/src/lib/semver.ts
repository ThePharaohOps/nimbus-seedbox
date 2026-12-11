/** Versions publiées de Nimbus : « 1.2.3 » ou « v1.2.3 » (pas de pré-version). */
const VERSION_RE = /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/;

export type Version = [number, number, number];

export function parseVersion(value: string): Version | null {
  const match = VERSION_RE.exec(value.trim());
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

/** Négatif si a < b, positif si a > b, 0 si égales. */
export function compareVersions(a: Version, b: Version): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

export const formatVersion = (v: Version): string => v.join('.');
