import { ChartLine, Table2 } from 'lucide-react';
import { useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { cn } from '../lib/cn.ts';
import { formatSpeed, formatSpeedTick, formatTime } from '../lib/format.ts';
import { defineMessages, useMessages } from '../lib/i18n.tsx';
import type { SpeedSample } from '../lib/types.ts';
import { IconButton } from './ui/button.tsx';

const WINDOW_MS = 15 * 60_000;
const PLOT_HEIGHT = 220;
const AXIS_BAND = 28;
const PAD = { top: 10, right: 16, left: 72 };

const SERIES = [
  { key: 'dl' as const, stroke: 'var(--series-dl)' },
  { key: 'ul' as const, stroke: 'var(--series-ul)' },
];

const messages = defineMessages({
  fr: {
    series: { dl: 'Réception', ul: 'Envoi' },
    caption: 'Débits moyens par minute',
    minute: 'Minute',
    dlAvg: 'Réception (moy.)',
    ulAvg: 'Envoi (moy.)',
    noData: 'Aucune mesure pour le moment',
    title: 'Débits',
    window: '15 dernières minutes',
    legend: 'Légende',
    showTable: 'Afficher sous forme de tableau',
    showChart: 'Afficher le graphique',
    chart: 'graphique',
    chartLabel: (dl: string, ul: string) =>
      `Graphique des débits. Réception actuelle ${dl}, envoi actuel ${ul}. Flèches gauche et droite pour parcourir les mesures.`,
    waiting: 'En attente des premières mesures…',
  },
  en: {
    series: { dl: 'Download', ul: 'Upload' },
    caption: 'Average transfer rates per minute',
    minute: 'Minute',
    dlAvg: 'Download (avg.)',
    ulAvg: 'Upload (avg.)',
    noData: 'No measurements yet',
    title: 'Transfer rates',
    window: 'Last 15 minutes',
    legend: 'Legend',
    showTable: 'Show as a table',
    showChart: 'Show the chart',
    chart: 'chart',
    chartLabel: (dl: string, ul: string) =>
      `Transfer rate chart. Current download ${dl}, current upload ${ul}. Use the left and right arrows to browse measurements.`,
    waiting: 'Waiting for the first measurements…',
  },
});

/** Échelle « propre » en unités binaires : 0, 256 Ko/s, 512 Ko/s… ou 0, 2 Mo/s, 4 Mo/s… */
function niceScale(max: number): { top: number; ticks: number[] } {
  const target = Math.max(max, 1024 * 1024);
  const unit = 1024 ** Math.floor(Math.log(target) / Math.log(1024));
  const raw = target / unit / 4;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / magnitude;
  const stepNorm = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10;
  const step = stepNorm * magnitude * unit;
  const top = Math.ceil(target / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top + step / 2; v += step) ticks.push(v);
  return { top, ticks };
}

function nearestIndex(samples: SpeedSample[], t: number): number {
  let lo = 0;
  let hi = samples.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid]!.t < t) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0 && Math.abs(samples[lo - 1]!.t - t) < Math.abs(samples[lo]!.t - t)) return lo - 1;
  return lo;
}

function SpeedTable({ samples }: { samples: SpeedSample[] }) {
  const t = useMessages(messages);
  const rows = useMemo(() => {
    const buckets = new Map<number, { dl: number; ul: number; n: number }>();
    for (const s of samples) {
      const minute = Math.floor(s.t / 60_000) * 60_000;
      const bucket = buckets.get(minute) ?? { dl: 0, ul: 0, n: 0 };
      bucket.dl += s.dl;
      bucket.ul += s.ul;
      bucket.n += 1;
      buckets.set(minute, bucket);
    }
    return [...buckets.entries()].sort((a, b) => b[0] - a[0]).map(([t, b]) => ({ t, dl: b.dl / b.n, ul: b.ul / b.n }));
  }, [samples]);

  return (
    <div className="max-h-[248px] overflow-y-auto rounded-xl border border-line">
      <table className="w-full text-sm">
        <caption className="sr-only">{t.caption}</caption>
        <thead className="sticky top-0 bg-surface-2 text-left text-xs text-ink-3">
          <tr>
            <th className="px-4 py-2 font-medium">{t.minute}</th>
            <th className="px-4 py-2 text-right font-medium">{t.dlAvg}</th>
            <th className="px-4 py-2 text-right font-medium">{t.ulAvg}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((row) => (
            <tr key={row.t}>
              <td className="px-4 py-2 tabular-nums text-ink-2">{formatTime(row.t)}</td>
              <td className="px-4 py-2 text-right tabular-nums text-ink">{formatSpeed(row.dl)}</td>
              <td className="px-4 py-2 text-right tabular-nums text-ink">{formatSpeed(row.ul)}</td>
            </tr>
          ))}
          {rows.length === 0 && (
            <tr>
              <td colSpan={3} className="px-4 py-6 text-center text-ink-3">
                {t.noData}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

export function SpeedChart({ samples, current }: { samples: SpeedSample[]; current: { dl: number; ul: number } }) {
  const t = useMessages(messages);
  const id = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const [view, setView] = useState<'chart' | 'table'>('chart');

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const observer = new ResizeObserver(([entry]) => entry && setWidth(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, [view]);

  const geometry = useMemo(() => {
    const end = samples.at(-1)?.t ?? Date.now();
    const start = end - WINDOW_MS;
    const plotW = Math.max(0, width - PAD.left - PAD.right);
    const max = samples.reduce((m, s) => Math.max(m, s.dl, s.ul), 0);
    const { top, ticks } = niceScale(max * 1.08);
    const x = (t: number) => PAD.left + ((t - start) / WINDOW_MS) * plotW;
    const y = (v: number) => PAD.top + PLOT_HEIGHT - (v / top) * PLOT_HEIGHT;
    const baseline = PAD.top + PLOT_HEIGHT;

    // Lignes interrompues quand des mesures manquent (qBittorrent indisponible).
    const gapMs = 10_000;
    const build = (key: 'dl' | 'ul') => {
      let line = '';
      let area = '';
      let segmentStart: SpeedSample | null = null;
      let previous: SpeedSample | null = null;
      for (const s of samples) {
        if (s.t < start) continue;
        const px = x(s.t).toFixed(1);
        const py = y(s[key]).toFixed(1);
        if (!previous || s.t - previous.t > gapMs) {
          if (segmentStart && previous)
            area += `L${x(previous.t).toFixed(1)},${baseline}L${x(segmentStart.t).toFixed(1)},${baseline}Z`;
          line += `M${px},${py}`;
          area += `M${px},${py}`;
          segmentStart = s;
        } else {
          line += `L${px},${py}`;
          area += `L${px},${py}`;
        }
        previous = s;
      }
      if (segmentStart && previous)
        area += `L${x(previous.t).toFixed(1)},${baseline}L${x(segmentStart.t).toFixed(1)},${baseline}Z`;
      return { line, area };
    };

    const timeTicks: number[] = [];
    const step = 5 * 60_000;
    for (let t = Math.ceil(start / step) * step; t <= end; t += step) timeTicks.push(t);

    return { start, end, plotW, top, ticks, x, y, baseline, dl: build('dl'), ul: build('ul'), timeTicks };
  }, [samples, width]);

  const visible = samples.filter((s) => s.t >= geometry.start);
  const hovered = hover !== null ? visible[hover] : undefined;

  const onPointerMove = (event: PointerEvent<SVGRectElement>) => {
    if (visible.length === 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - rect.left) / rect.width;
    setHover(nearestIndex(visible, geometry.start + ratio * WINDOW_MS));
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (visible.length === 0) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const delta = event.key === 'ArrowLeft' ? -1 : 1;
      setHover((h) =>
        Math.max(0, Math.min(visible.length - 1, (h ?? visible.length - 1) + delta * (event.shiftKey ? 15 : 1))),
      );
    } else if (event.key === 'Escape') {
      setHover(null);
    }
  };

  const tooltipLeft = hovered ? geometry.x(hovered.t) : 0;
  const flip = tooltipLeft > width - 200;

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold text-ink">{t.title}</h2>
          <p className="text-[13px] text-ink-3">{t.window}</p>
        </div>
        <div className="flex items-center gap-4">
          <ul className="flex flex-wrap items-center gap-x-5 gap-y-1" aria-label={t.legend}>
            {SERIES.map((s) => (
              <li key={s.key} className="flex items-center gap-2 text-[13px]">
                <span className="h-0.5 w-4 rounded-full" style={{ background: s.stroke }} aria-hidden />
                <span className="text-ink-3">{t.series[s.key]}</span>
                <span className="font-semibold tabular-nums text-ink">{formatSpeed(current[s.key])}</span>
              </li>
            ))}
          </ul>
          <IconButton
            label={view === 'chart' ? t.showTable : t.showChart}
            size="sm"
            onClick={() => setView((v) => (v === 'chart' ? 'table' : 'chart'))}
          >
            {view === 'chart' ? <Table2 className="size-4" /> : <ChartLine className="size-4" />}
          </IconButton>
        </div>
      </div>

      {view === 'table' ? (
        <SpeedTable samples={visible} />
      ) : (
        <div
          ref={containerRef}
          className="relative outline-none focus-visible:rounded-lg focus-visible:ring-2 focus-visible:ring-brand/40"
          style={{ height: PAD.top + PLOT_HEIGHT + AXIS_BAND }}
          tabIndex={0}
          role="group"
          aria-roledescription={t.chart}
          aria-label={t.chartLabel(formatSpeed(current.dl), formatSpeed(current.ul))}
          onKeyDown={onKeyDown}
          onFocus={() => visible.length && setHover(visible.length - 1)}
          onBlur={() => setHover(null)}
        >
          {width > 0 && (
            <svg
              width={width}
              height={PAD.top + PLOT_HEIGHT + AXIS_BAND}
              className="block overflow-visible"
              aria-hidden
            >
              <defs>
                {SERIES.map((s) => (
                  <linearGradient key={s.key} id={`${id}-${s.key}`} x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor={s.stroke} stopOpacity="0.14" />
                    <stop offset="100%" stopColor={s.stroke} stopOpacity="0.02" />
                  </linearGradient>
                ))}
              </defs>

              {geometry.ticks.map((tick) => (
                <g key={tick}>
                  <line
                    x1={PAD.left}
                    x2={width - PAD.right}
                    y1={geometry.y(tick)}
                    y2={geometry.y(tick)}
                    stroke={tick === 0 ? 'var(--axis)' : 'var(--grid)'}
                    strokeWidth="1"
                    shapeRendering="crispEdges"
                  />
                  <text
                    x={PAD.left - 10}
                    y={geometry.y(tick)}
                    dy="0.32em"
                    textAnchor="end"
                    className="fill-ink-3 text-[11px] tabular-nums"
                  >
                    {formatSpeedTick(tick)}
                  </text>
                </g>
              ))}

              {geometry.timeTicks.map((t) => (
                <text
                  key={t}
                  x={geometry.x(t)}
                  y={geometry.baseline + 18}
                  textAnchor="middle"
                  className="fill-ink-3 text-[11px] tabular-nums"
                >
                  {formatTime(t)}
                </text>
              ))}

              {SERIES.map((s) => (
                <path key={`${s.key}-area`} d={geometry[s.key].area} fill={`url(#${id}-${s.key})`} />
              ))}
              {SERIES.map((s) => (
                <path
                  key={`${s.key}-line`}
                  d={geometry[s.key].line}
                  fill="none"
                  stroke={s.stroke}
                  strokeWidth="2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              ))}

              {hovered && (
                <g>
                  <line
                    x1={geometry.x(hovered.t)}
                    x2={geometry.x(hovered.t)}
                    y1={PAD.top}
                    y2={geometry.baseline}
                    stroke="var(--border-strong)"
                    strokeWidth="1"
                    shapeRendering="crispEdges"
                  />
                  {SERIES.map((s) => (
                    <circle
                      key={s.key}
                      cx={geometry.x(hovered.t)}
                      cy={geometry.y(hovered[s.key])}
                      r="4"
                      fill={s.stroke}
                      stroke="var(--surface)"
                      strokeWidth="2"
                    />
                  ))}
                </g>
              )}

              <rect
                x={PAD.left}
                y={PAD.top}
                width={geometry.plotW}
                height={PLOT_HEIGHT}
                fill="transparent"
                onPointerMove={onPointerMove}
                onPointerLeave={() => setHover(null)}
              />
            </svg>
          )}

          {visible.length === 0 && width > 0 && (
            <div className="pointer-events-none absolute inset-x-0 top-1/3 text-center text-sm text-ink-3">
              {t.waiting}
            </div>
          )}

          {hovered && (
            <div
              className={cn(
                'pointer-events-none absolute top-2 z-10 min-w-40 rounded-xl border border-line bg-surface/95 px-3 py-2.5 shadow-[0_12px_32px_-12px_rgb(0_0_0/0.35)] backdrop-blur',
                flip ? '-translate-x-[calc(100%+12px)]' : 'translate-x-3',
              )}
              style={{ left: tooltipLeft }}
            >
              <p className="mb-1.5 text-xs tabular-nums text-ink-3">{formatTime(hovered.t, true)}</p>
              {SERIES.map((s) => (
                <p key={s.key} className="flex items-center gap-2 text-[13px]">
                  <span className="h-0.5 w-3 rounded-full" style={{ background: s.stroke }} aria-hidden />
                  <span className="font-semibold tabular-nums text-ink">{formatSpeed(hovered[s.key])}</span>
                  <span className="text-ink-3">{t.series[s.key]}</span>
                </p>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
