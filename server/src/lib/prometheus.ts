/**
 * Format texte d'exposition de Prometheus (version 0.0.4), sans dépendance.
 * https://prometheus.io/docs/instrumenting/exposition_formats/
 */

export const PROMETHEUS_CONTENT_TYPE = 'text/plain; version=0.0.4; charset=utf-8';

export interface Sample {
  labels?: Record<string, string>;
  value: number;
}

type Samples = number | boolean | Sample[];

const NAME_RE = /^[a-zA-Z_:][a-zA-Z0-9_:]*$/;
const LABEL_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

const escapeHelp = (text: string) => text.replace(/\\/g, '\\\\').replace(/\n/g, '\\n');
const escapeLabel = (text: string) => escapeHelp(text).replace(/"/g, '\\"');

function formatValue(value: number): string {
  if (Number.isNaN(value)) return 'NaN';
  if (value === Infinity) return '+Inf';
  if (value === -Infinity) return '-Inf';
  return String(value);
}

export class MetricsWriter {
  readonly #lines: string[] = [];
  readonly #names = new Set<string>();

  /** Valeur instantanée (débit, nombre de torrents…). */
  gauge(name: string, help: string, samples: Samples): this {
    return this.#metric('gauge', name, help, samples);
  }

  /** Total qui ne fait que croître (le nom se termine par `_total`). */
  counter(name: string, help: string, samples: Samples): this {
    if (!name.endsWith('_total')) throw new Error(`Compteur sans suffixe _total : ${name}`);
    return this.#metric('counter', name, help, samples);
  }

  toString(): string {
    return `${this.#lines.join('\n')}\n`;
  }

  #metric(type: 'gauge' | 'counter', name: string, help: string, samples: Samples): this {
    if (!NAME_RE.test(name) || this.#names.has(name)) throw new Error(`Nom de métrique invalide : ${name}`);
    this.#names.add(name);
    this.#lines.push(`# HELP ${name} ${escapeHelp(help)}`, `# TYPE ${name} ${type}`);
    const list = Array.isArray(samples) ? samples : [{ value: Number(samples) }];
    for (const { labels = {}, value } of list) {
      const pairs = Object.entries(labels).map(([key, text]) => {
        if (!LABEL_RE.test(key)) throw new Error(`Étiquette invalide : ${key}`);
        return `${key}="${escapeLabel(text)}"`;
      });
      this.#lines.push(`${name}${pairs.length ? `{${pairs.join(',')}}` : ''} ${formatValue(value)}`);
    }
    return this;
  }
}
