import { useState, type MouseEvent } from "react";
import type { Checkin, LifeEvent } from "../../psych/model";

const W = 640;
const H = 220;
const M = { l: 28, r: 70, t: 14, b: 30 };
const SERIES = [
  { key: "mood", label: "Mood", color: "var(--series-1)" },
  { key: "anxiety", label: "Anxiety", color: "var(--series-2)" },
] as const;

const day = (ms: number) => new Date(ms).toLocaleDateString(undefined, { month: "short", day: "numeric" });

/** Mood and anxiety (both 0–10, one axis) over time, with life events marked along the bottom. */
export function TrendChart({ checkins, events }: { checkins: Checkin[]; events: LifeEvent[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const pts = [...checkins].sort((a, b) => a.at - b.at);
  if (pts.length < 2) return <div className="muted small">The trend chart appears after two check-ins.</div>;

  const t0 = pts[0].at;
  const t1 = pts[pts.length - 1].at;
  const x = (t: number) => M.l + ((t - t0) / (t1 - t0)) * (W - M.l - M.r);
  const y = (v: number) => M.t + (1 - v / 10) * (H - M.t - M.b);
  const shownEvents = events.filter((e) => e.at >= t0 && e.at <= t1);

  const onMove = (e: MouseEvent<SVGRectElement>) => {
    const box = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    let best = 0;
    pts.forEach((p, i) => {
      if (Math.abs(x(p.at) - px) < Math.abs(x(pts[best].at) - px)) best = i;
    });
    setHover(best);
  };
  const h = hover === null ? null : pts[hover];

  return (
    <figure className="trend">
      <div className="legend" aria-hidden>
        {SERIES.map((s) => (
          <span key={s.key}>
            <i style={{ background: s.color }} />
            {s.label}
          </span>
        ))}
        <span>
          <i className="event-key" />
          Event
        </span>
      </div>
      <div className="trend-plot">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Mood and anxiety from ${day(t0)} to ${day(t1)}; values are listed in the table below.`}>
          {[0, 5, 10].map((v) => (
            <g key={v}>
              <line className="grid" x1={M.l} x2={W - M.r} y1={y(v)} y2={y(v)} />
              <text className="axis" x={M.l - 6} y={y(v) + 4} textAnchor="end">
                {v}
              </text>
            </g>
          ))}
          <text className="axis" x={M.l} y={H - 8}>
            {day(t0)}
          </text>
          <text className="axis" x={W - M.r} y={H - 8} textAnchor="end">
            {day(t1)}
          </text>
          {shownEvents.map((e) => (
            <path key={e.id} className="event-mark" d={`M${x(e.at)} ${H - M.b - 10} l5 5 l-5 5 l-5 -5 Z`}>
              <title>{`${day(e.at)} · ${e.category}: ${e.title}`}</title>
            </path>
          ))}
          {SERIES.map((s) => {
            const last = pts[pts.length - 1];
            return (
              <g key={s.key}>
                <polyline className="line" stroke={s.color} points={pts.map((p) => `${x(p.at)},${y(p[s.key])}`).join(" ")} />
                {pts.map((p) => (
                  <circle key={p.id} className="dot" cx={x(p.at)} cy={y(p[s.key])} r={4} fill={s.color} />
                ))}
                <text className="end-label" x={x(last.at) + 8} y={y(last[s.key]) + 4}>
                  {s.label} {last[s.key]}
                </text>
              </g>
            );
          })}
          {h && <line className="crosshair" x1={x(h.at)} x2={x(h.at)} y1={M.t} y2={H - M.b} />}
          <rect x={M.l} y={M.t} width={W - M.l - M.r} height={H - M.t - M.b} fill="transparent" onMouseMove={onMove} onMouseLeave={() => setHover(null)} />
        </svg>
        {h && (
          <div className="trend-tip" style={{ left: `${(x(h.at) / W) * 100}%` }} role="status">
            <b>{new Date(h.at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</b>
            <span>Mood {h.mood} · Anxiety {h.anxiety}</span>
            {h.sleepHours !== undefined && <span>Sleep {h.sleepHours} h</span>}
          </div>
        )}
      </div>
    </figure>
  );
}
