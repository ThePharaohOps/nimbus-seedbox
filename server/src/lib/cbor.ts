/**
 * Décodeur CBOR (RFC 8949) minimal et strict, suffisant pour WebAuthn : entiers, chaînes
 * d'octets et de texte, tableaux, tables, booléens et null. Les longueurs indéfinies, les
 * étiquettes et les flottants (absents des données WebAuthn) sont refusés, tout comme une
 * imbrication trop profonde ou une longueur qui dépasse les données.
 */

export type CborValue = number | string | Uint8Array | boolean | null | CborValue[] | Map<CborKey, CborValue>;
export type CborKey = number | string;

const MAX_DEPTH = 16;

export class CborError extends Error {}

/** Décode une valeur à partir de `offset` ; renvoie la valeur et la position qui suit. */
export function decodeCbor(data: Uint8Array, offset = 0): { value: CborValue; offset: number } {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let pos = offset;

  const need = (n: number) => {
    if (pos + n > data.length) throw new CborError('CBOR tronqué');
  };

  const readLength = (info: number): number => {
    if (info < 24) return info;
    if (info === 24) {
      need(1);
      return view.getUint8(pos++);
    }
    if (info === 25) {
      need(2);
      const value = view.getUint16(pos);
      pos += 2;
      return value;
    }
    if (info === 26) {
      need(4);
      const value = view.getUint32(pos);
      pos += 4;
      return value;
    }
    if (info === 27) {
      need(8);
      const value = view.getBigUint64(pos);
      pos += 8;
      if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw new CborError('Entier CBOR trop grand');
      return Number(value);
    }
    throw new CborError('Longueur CBOR non prise en charge');
  };

  const read = (depth: number): CborValue => {
    if (depth > MAX_DEPTH) throw new CborError('CBOR trop imbriqué');
    need(1);
    const initial = view.getUint8(pos++);
    const major = initial >> 5;
    const info = initial & 0x1f;
    switch (major) {
      case 0:
        return readLength(info);
      case 1:
        return -1 - readLength(info);
      case 2: {
        const length = readLength(info);
        need(length);
        const bytes = new Uint8Array(data.subarray(pos, pos + length)); // copie indépendante
        pos += length;
        return bytes;
      }
      case 3: {
        const length = readLength(info);
        need(length);
        const text = new TextDecoder('utf-8', { fatal: true }).decode(data.subarray(pos, pos + length));
        pos += length;
        return text;
      }
      case 4: {
        const length = readLength(info);
        if (length > data.length) throw new CborError('Tableau CBOR invalide');
        const items: CborValue[] = [];
        for (let i = 0; i < length; i++) items.push(read(depth + 1));
        return items;
      }
      case 5: {
        const length = readLength(info);
        if (length > data.length) throw new CborError('Table CBOR invalide');
        const map = new Map<CborKey, CborValue>();
        for (let i = 0; i < length; i++) {
          const key = read(depth + 1);
          if (typeof key !== 'number' && typeof key !== 'string') throw new CborError('Clé CBOR invalide');
          if (map.has(key)) throw new CborError('Clé CBOR en double');
          map.set(key, read(depth + 1));
        }
        return map;
      }
      case 7:
        if (info === 20) return false;
        if (info === 21) return true;
        if (info === 22) return null;
        throw new CborError('Valeur CBOR non prise en charge');
      default:
        throw new CborError('Type CBOR non pris en charge');
    }
  };

  const value = read(0);
  return { value, offset: pos };
}
