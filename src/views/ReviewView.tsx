import { useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { Bell, CalendarDays, ChartNoAxesColumn, Check, ChevronLeft, ChevronRight, FileText, SkipForward } from "lucide-react";
import { NoteLink } from "../components/NoteLink";
import { Button, IconButton, Segmented } from "../components/ui";
import { useI18n } from "../i18n";
import { alerts, type DayMark } from "../lib/alerts";
import { useData } from "../lib/data";
import { formatDay, fromIsoDay, toIsoDay, todayIso } from "../lib/dates";
import { notes } from "../lib/notes";
import { useRoute } from "../lib/route";
import { TINT, formatDuration, repeatLabel, sessions, toMin, workedSecs, type Color, type Session } from "../lib/sessions";
import { ariaKeys, useShortcuts, withKeys } from "../lib/shortcuts";

type Period = "week" | "month";
type Tone = Color | "gray";

/** The days of the week (Monday first) or the month holding today, moved by `offset` periods. */
function rangeOf(period: Period, offset: number) {
  const d = new Date();
  if (period === "week") {
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + offset * 7);
    return Array.from({ length: 7 }, (_, i) => {
      const x = new Date(d);
      x.setDate(d.getDate() + i);
      return toIsoDay(x);
    });
  }
  const first = new Date(d.getFullYear(), d.getMonth() + offset, 1);
  const count = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return Array.from({ length: count }, (_, i) => toIsoDay(new Date(first.getFullYear(), first.getMonth(), i + 1)));
}

/** Minutes a session was planned for: its slot, when it had one. */
const plannedMin = (s: Session) => (s.start && s.end ? toMin(s.end) - toMin(s.start) : 0);

/** What has happened by `today`: nothing still to come counts yet. */
const happened = (list: Session[], today: string) => list.filter((s) => s.day <= today && s.state !== "planned");
const workedIn = (list: Session[]) => list.reduce((sum, s) => sum + workedSecs(s), 0);
/** Its own colour, else its space's. */
const toneOf = (s: Session): Tone => s.color ?? s.space_color ?? "gray";

/** The place of a mark in its chart, for the delay it draws in with (see `.review-*` in styles.css). */
const nth = (i: number) => ({ "--i": i }) as CSSProperties;
const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** A number that counts up when it first shows, then moves to each new value. */
function useCounted(to: number) {
  const [shown, setShown] = useState(() => (reducedMotion() ? to : 0));
  const from = useRef(shown);
  useEffect(() => {
    if (reducedMotion()) {
      from.current = to;
      setShown(to);
      return;
    }
    const start = performance.now();
    const a = from.current;
    let frame = 0;
    const tick = (now: number) => {
      const k = Math.min(1, (now - start) / 800);
      from.current = a + (to - a) * (1 - (1 - k) ** 3);
      setShown(from.current);
      if (k < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [to]);
  return shown;
}

/** `value` counted up and written by `format`; read out whole. */
function Counted({ value, format }: { value: number; format: (n: number) => string }) {
  const shown = useCounted(value);
  return (
    <>
      <span className="sr-only">{format(value)}</span>
      <span aria-hidden>{format(Math.round(shown))}</span>
    </>
  );
}

/** A share of a whole, as a ring that fills in. */
function Ring({ value, color, size = 56, stroke = 6, i = 0, children }: { value: number; color: string; size?: number; stroke?: number; i?: number; children?: ReactNode }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const len = c * Math.min(1, Math.max(0, value));
  return (
    <span className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg aria-hidden width={size} height={size} className="absolute inset-0 -rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--color-soft-2)" strokeWidth={stroke} />
        {len > 0 && (
          <circle
            className="review-sweep"
            style={{ ...nth(i), "--len": len } as CSSProperties}
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={color}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${len} ${c}`}
          />
        )}
      </svg>
      <span className="relative text-[11px] font-semibold tabular-nums">{children}</span>
    </span>
  );
}

/** A titled card of the review. */
function Card({ title, aside, children, i = 0, className = "" }: { title: string; aside?: ReactNode; children: ReactNode; i?: number; className?: string }) {
  return (
    <section style={nth(i)} className={`review-rise flex min-w-0 flex-col gap-4 rounded-2xl border border-line bg-white p-5 ${className}`}>
      <header className="flex items-baseline justify-between gap-3">
        <h2 className="text-[13px] font-medium text-muted">{title}</h2>
        {aside && <span className="text-[12px] text-muted tabular-nums">{aside}</span>}
      </header>
      {children}
    </section>
  );
}

/** One of the figures on top: its mark (a ring, an icon), its label, value and a line under. */
function Kpi({ label, value, sub, mark, i, loading, className = "" }: { label: string; value: ReactNode; sub?: ReactNode; mark?: ReactNode; i: number; loading: boolean; className?: string }) {
  return (
    <div style={nth(i)} className={`review-rise flex min-w-0 items-center gap-3.5 rounded-2xl border border-line bg-white px-4 py-3.5 ${className}`}>
      {!loading && mark}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="truncate text-[12px] text-muted">{label}</span>
        {loading ? (
          <span aria-hidden className="h-[28px] w-20 animate-pulse rounded-md bg-soft-2" />
        ) : (
          <span className="font-head text-[28px] leading-none font-semibold tracking-[-0.03em] tabular-nums">{value}</span>
        )}
        <span className="min-h-[18px] truncate text-[12px] text-muted">{!loading && sub}</span>
      </div>
    </div>
  );
}

/** The time worked against the period before: the gap, and both as bars on one scale. */
function Change({ now, before, period, i, loading }: { now: number; before: number; period: Period; i: number; loading: boolean }) {
  const { t } = useI18n();
  const delta = now - before;
  const same = Math.abs(delta) < 60;
  const scale = Math.max(now, before, 1);
  return (
    <Kpi
      i={i}
      loading={loading}
      label={t(period === "week" ? "review.vsLastWeek" : "review.vsLastMonth")}
      value={
        same ? t("review.same") : <Counted value={Math.abs(delta)} format={(n) => `${delta > 0 ? "+" : "−"}${formatDuration(t, n)}`} />
      }
      sub={
        <span aria-hidden className="mt-1 flex flex-col gap-1">
          <span className="block h-1.5 rounded-full bg-soft-2" style={{ width: `${(before / scale) * 100}%` }} />
          <span className="review-grow-x block h-1.5 rounded-full bg-ink" style={{ ...nth(i), width: `${(now / scale) * 100}%` }} />
        </span>
      }
    />
  );
}

type Project = { key: string; name: string; color: Tone; secs: number };

/** Time worked per project: a ring of their shares around the total, then one bar each, longest first. */
function ByProject({ projects, total }: { projects: Project[]; total: number }) {
  const { t } = useI18n();
  const max = Math.max(...projects.map((p) => p.secs), 1);
  const size = 136;
  const stroke = 18;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  // A small gap between arcs, none when one space has it all.
  const gap = projects.length > 1 ? 3 : 0;
  let at = 0;
  return (
    <div className="flex flex-col gap-4">
      <span className="relative mx-auto grid place-items-center" style={{ width: size, height: size }}>
        <svg aria-hidden width={size} height={size} className="absolute inset-0 -rotate-90">
          {projects.map((p, i) => {
            const len = Math.max(0, (p.secs / Math.max(total, 1)) * c - gap);
            const arc = (
              <circle
                key={p.key}
                className="review-sweep"
                style={{ ...nth(i), "--len": len } as CSSProperties}
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                stroke={TINT[p.color].ink}
                strokeWidth={stroke}
                strokeDasharray={`${len} ${c}`}
                transform={`rotate(${(at / c) * 360} ${size / 2} ${size / 2})`}
              />
            );
            at += len + gap;
            return arc;
          })}
        </svg>
        <span className="relative font-head text-[21px] font-semibold tracking-[-0.02em] tabular-nums">
          <Counted value={total} format={(n) => formatDuration(t, n)} />
        </span>
      </span>
      <ul className="flex flex-col gap-2.5" aria-label={t("review.byProject")}>
        {projects.map((p, i) => {
          const share = Math.round((p.secs / Math.max(total, 1)) * 100);
          return (
            <li
              key={p.key}
              data-review-project={p.key}
              tabIndex={0}
              aria-label={t("review.share", { name: p.name, time: formatDuration(t, p.secs), share })}
              title={t("review.share", { name: p.name, time: formatDuration(t, p.secs), share })}
              className="group flex flex-col gap-1.5 rounded-md outline-offset-4"
            >
              <span className="flex items-baseline justify-between gap-3 text-[13px]">
                <span className="flex min-w-0 items-center gap-2">
                  <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: TINT[p.color].ink }} />
                  <span className="truncate">{p.name}</span>
                </span>
                <span className="shrink-0 text-muted tabular-nums">
                  {formatDuration(t, p.secs)}
                  <span className="ml-2 font-medium text-ink">{share} %</span>
                </span>
              </span>
              <span aria-hidden className="h-1.5 overflow-hidden rounded-full" style={{ background: TINT[p.color].bg }}>
                <span
                  style={{ ...nth(i), width: `${Math.max(2, (p.secs / max) * 100)}%`, background: TINT[p.color].ink }}
                  className="review-grow-x block h-full rounded-full transition-[filter] group-hover:brightness-90"
                />
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** One day's time worked in one space. */
type Slice = { key: string; color: Tone; secs: number };

/**
 * Time worked per day: one column each on a shared baseline, stacked by space in its
 * colour, the day's average as a dashed line. Hover or focus (the arrows move between
 * days) tells the day and the time; over a week each column says its time above it.
 */
function ByDay({ days, stacks, today }: { days: string[]; stacks: Slice[][]; today: string }) {
  const { t, intl } = useI18n();
  const secs = stacks.map((stack) => stack.reduce((sum, x) => sum + x.secs, 0));
  const [shown, setShown] = useState<number | null>(null);
  /** The one day in the tab order: today, or the first; then the last one visited. */
  const [stop, setStop] = useState(() => Math.max(0, days.indexOf(today)));
  // Room above the tallest column for its time.
  const max = Math.max(...secs, 1) * 1.15;
  const worked = secs.filter((s) => s > 0);
  const average = worked.length ? worked.reduce((a, b) => a + b, 0) / worked.length : 0;
  const week = days.length <= 7;
  const label = (d: string) =>
    week ? new Intl.DateTimeFormat(intl, { weekday: "short" }).format(fromIsoDay(d)) : String(Number(d.slice(8)));
  const focusDay = (i: number) => document.querySelector<HTMLElement>(`[data-review-day="${days[i]}"]`)?.focus();
  return (
    <div className="flex min-h-[200px] flex-1 flex-col gap-2">
      {/* The arrows move between days here, not between periods. */}
      <div
        data-own-keys
        className={`relative flex flex-1 items-end border-b border-line ${week ? "gap-3" : "gap-[3px]"}`}
        role="list"
        aria-label={t("review.byDay")}
      >
        {average > 0 && (
          <span
            aria-hidden
            title={t("review.average", { time: formatDuration(t, average) })}
            className="review-fade pointer-events-none absolute inset-x-0 border-t border-dashed border-line-strong"
            style={{ bottom: `${(average / max) * 100}%` }}
          >
            <span className="absolute right-0 -translate-y-full bg-white pb-0.5 pl-1.5 text-[11px] text-muted tabular-nums">
              {t("review.averageShort", { time: formatDuration(t, average) })}
            </span>
          </span>
        )}
        {days.map((d, i) => (
          <div
            key={d}
            role="listitem"
            tabIndex={i === Math.min(stop, days.length - 1) ? 0 : -1}
            data-review-day={d}
            aria-label={t("common.labelled", { label: formatDay(d, intl), value: formatDuration(t, secs[i]) })}
            className={`group flex h-full flex-1 cursor-default flex-col items-center justify-end gap-1.5 rounded-t-lg outline-offset-2 ${
              d === today ? "bg-linear-to-t from-soft to-transparent" : ""
            }`}
            onMouseEnter={() => setShown(i)}
            onMouseLeave={() => setShown(null)}
            onFocus={() => {
              setShown(i);
              setStop(i);
            }}
            onBlur={() => setShown(null)}
            onKeyDown={(e) => {
              const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: days.length - 1 }[e.key];
              if (to === undefined || to < 0 || to >= days.length) return;
              e.preventDefault();
              focusDay(to);
            }}
          >
            {week && secs[i] > 0 && (
              <span aria-hidden style={nth(i)} className="review-fade text-[11.5px] text-muted tabular-nums">
                {formatDuration(t, secs[i])}
              </span>
            )}
            <span
              style={{ ...nth(i), height: secs[i] ? `${Math.max(3, (secs[i] / max) * 100)}%` : 0 }}
              className={`review-grow-y flex w-full flex-col-reverse gap-0.5 overflow-hidden transition-[height,filter] duration-500 ${
                week ? "max-w-11 rounded-t-lg rounded-b-[3px]" : "max-w-7 rounded-t-[4px]"
              } ${shown === i ? "brightness-90" : ""}`}
            >
              {stacks[i].map((x) => (
                <span key={x.key} data-review-slice={x.key} style={{ flex: x.secs, background: TINT[x.color].ink }} />
              ))}
            </span>
          </div>
        ))}
        {shown !== null && (
          <span
            role="tooltip"
            className="animate-pop pointer-events-none absolute -top-2 z-10 -translate-x-1/2 -translate-y-full rounded-lg bg-ink px-2 py-1 text-[12px] whitespace-nowrap text-white"
            style={{ left: `${((shown + 0.5) / days.length) * 100}%` }}
          >
            {formatDay(days[shown], intl)} · {formatDuration(t, secs[shown])}
          </span>
        )}
      </div>
      <div className={`flex text-[11px] text-muted capitalize ${week ? "gap-3" : "gap-[3px]"}`}>
        {days.map((d, i) => (
          <span key={d} className={`flex-1 text-center ${d === today ? "font-semibold text-ink" : ""}`}>
            {week || i % 5 === 0 || d === today ? label(d) : ""}
          </span>
        ))}
      </div>
    </div>
  );
}

type Series = { id: number; title: string; color: Tone; rule: string; list: Session[] };

/** How each series held over the period: one mark per session, filled when done. */
function BySeries({ series }: { series: Series[] }) {
  const { t, intl } = useI18n();
  return (
    <ul className="-my-2 flex flex-col" aria-label={t("review.series")}>
      {series.map((s) => {
        const done = s.list.filter((x) => x.state === "done").length;
        const secs = workedIn(s.list);
        const ink = TINT[s.color].ink;
        return (
          <li
            key={s.id}
            data-review-series={s.id}
            className="grid grid-cols-[minmax(0,170px)_minmax(0,1fr)_auto] items-center gap-4 border-b border-line py-2.5 text-[13px] last:border-0"
          >
            <span className="flex min-w-0 flex-col">
              <span className="flex min-w-0 items-center gap-2">
                <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: ink }} />
                <span className="truncate font-medium">{s.title}</span>
              </span>
              <span className="truncate pl-4 text-[12px] text-muted">{s.rule}</span>
            </span>
            <span className="flex flex-wrap items-center gap-1.5">
              {s.list.map((x, i) => (
                <span
                  key={x.id}
                  role="img"
                  aria-label={t("common.labelled", { label: formatDay(x.day, intl), value: t(`session.state.${x.state}`) })}
                  title={`${formatDay(x.day, intl)} · ${t(`session.state.${x.state}`)}`}
                  style={{
                    ...nth(i),
                    ...(x.state === "done"
                      ? { background: ink, borderColor: ink }
                      : x.state === "stopped"
                        ? { borderColor: ink }
                        : x.state === "missed"
                          ? { borderColor: TINT.amber.ink, background: "var(--color-warn-bg)" }
                          : { borderColor: "var(--color-line-strong)" }),
                  }}
                  className="review-pop size-4 rounded-[5px] border-2"
                />
              ))}
            </span>
            <span className="flex items-baseline gap-3 text-right whitespace-nowrap text-muted tabular-nums">
              <span>{t("review.seriesDone", { done, count: s.list.length })}</span>
              <span className="w-14">{secs >= 60 ? formatDuration(t, secs) : ""}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** A highlight: tinted by the space it belongs to, plain when it belongs to none. */
function Highlight({ label, value, sub, tone, i }: { label: string; value: string; sub: string; tone?: Tone; i: number }) {
  const look = tone ? { background: TINT[tone].bg, color: TINT[tone].text } : { background: "var(--color-soft)" };
  return (
    <div style={{ ...nth(i), ...look }} className="review-rise flex min-w-0 flex-col gap-0.5 rounded-xl p-3 text-[12px]">
      <span className={tone ? "" : "text-muted"}>{label}</span>
      <span className="truncate font-head text-[19px] leading-tight font-semibold tracking-[-0.02em] first-letter:uppercase">{value}</span>
      <span className={`truncate tabular-nums ${tone ? "" : "text-muted"}`}>{sub}</span>
    </div>
  );
}

/** A block that opens on a click, closed at first. */
function Fold({ title, aside, children, ...rest }: { title: string; aside?: ReactNode; children: ReactNode; [data: `data-${string}`]: string }) {
  return (
    <details {...rest} className="group rounded-2xl border border-line bg-white">
      <summary className="flex cursor-pointer list-none items-center gap-2.5 rounded-2xl px-5 py-3.5 text-[13px] [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden className="size-4 text-muted transition-transform group-open:rotate-90" />
        <span className="font-medium">{title}</span>
        {aside && <span className="text-muted tabular-nums">{aside}</span>}
      </summary>
      <div className="border-t border-line">{children}</div>
    </details>
  );
}

/**
 * When the time went, day by day: each session laid on its day's hours, in its colour,
 * at its slot (one at no set time: where its last run ended), and each reminder as a
 * bell at the time it was done, or is due. Skipped or missed sessions are outlined;
 * today has a mark at the current time. Pointing at a session or a bell sums it up.
 */
function Days({ days, list, marks, spaceName, today }: {
  days: string[];
  list: Session[];
  marks: DayMark[];
  spaceName: (id: number) => string | undefined;
  today: string;
}) {
  const { t, intl } = useI18n();
  const [hover, setHover] = useState<{ day: string; at: number; card: ReactNode } | null>(null);
  const week = days.length <= 7;
  const slot = (s: Session) => {
    if (s.start && s.end) return [toMin(s.start), toMin(s.end)];
    const secs = workedSecs(s);
    if (!secs || !s.last_run_end?.startsWith(s.day)) return null;
    const end = toMin(s.last_run_end.slice(11, 16));
    return [Math.max(0, end - secs / 60), end];
  };
  const placed = list.flatMap((s) => {
    const at = slot(s);
    return at ? [{ s, from: at[0], to: Math.max(at[1], at[0] + 5) }] : [];
  });
  const bells = marks.map((m) => ({ m, day: m.at.slice(0, 10), at: toMin(m.at.slice(11, 16)) }));
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  // 8:00 to 20:00 at least, stretched on even hours to the hours used, and to now on today.
  const ends = placed.map((p) => p.to).concat(bells.map((b) => b.at + 1), days.includes(today) ? [nowMin + 1] : []);
  const starts = placed.map((p) => p.from).concat(bells.map((b) => b.at));
  const from = Math.min(8 * 60, ...starts.map((m) => Math.floor(m / 120) * 120));
  const to = Math.min(24 * 60, Math.max(20 * 60, ...ends.map((m) => Math.ceil(m / 120) * 120)));
  const x = (m: number) => ((m - from) / (to - from)) * 100;
  const hours = Array.from({ length: (to - from) / 120 + 1 }, (_, i) => from + i * 120);
  const dayName = (d: string) =>
    new Intl.DateTimeFormat(intl, week ? { weekday: "short", day: "numeric" } : { day: "numeric" }).format(fromIsoDay(d));
  const point = (day: string, at: number, card: ReactNode) => ({
    onMouseEnter: () => setHover({ day, at, card }),
    onMouseLeave: () => setHover(null),
    onFocus: () => setHover({ day, at, card }),
    onBlur: () => setHover(null),
  });

  return (
    <div className="flex flex-col gap-1.5 px-5 py-4">
      {days.map((d, di) => {
        const items = placed.filter((p) => p.s.day === d);
        const secs = workedIn(list.filter((s) => s.day === d));
        return (
          <div key={d} data-review-lane={d} className="grid grid-cols-[52px_minmax(0,1fr)_56px] items-center gap-3 text-[12.5px]">
            <span className={`capitalize ${d === today ? "font-semibold" : "text-muted"}`}>{dayName(d)}</span>
            <div className={`relative rounded-lg border border-line bg-white ${week ? "h-8" : "h-6"}`}>
              {hours.slice(1, -1).map((h) => (
                <span key={h} aria-hidden className="absolute inset-y-0 border-l border-line/70" style={{ left: `${x(h)}%` }} />
              ))}
              {items.map(({ s, from: a, to: b }, i) => {
                const tint = TINT[toneOf(s)];
                const off = s.state === "skipped" || s.state === "missed";
                const title = s.title || s.pages[0]?.title || t("common.untitled");
                return (
                  <span
                    key={s.id}
                    tabIndex={0}
                    data-review-block={s.id}
                    aria-label={`${title} · ${t(`session.state.${s.state}`)}`}
                    {...point(d, (a + b) / 2, <SessionSummary s={s} title={title} space={s.space_id === null ? undefined : spaceName(s.space_id)} />)}
                    style={{
                      ...nth(di + i),
                      left: `${x(a)}%`,
                      width: `${x(b) - x(a)}%`,
                      background: off ? "transparent" : tint.bg,
                      borderColor: tint.ink,
                      color: tint.text,
                    }}
                    className={`review-grow-x absolute inset-y-[3px] flex items-center overflow-hidden rounded-md border-l-[3px] px-1.5 text-[11.5px] whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-ink ${
                      off ? "border border-dashed border-l-[3px] opacity-70" : "font-medium"
                    }`}
                  >
                    {week && b - a >= 75 ? title : ""}
                  </span>
                );
              })}
              {bells
                .filter((b) => b.day === d)
                .map(({ m, at }, i) => (
                  <span
                    key={`${m.alert_id ?? "x"}-${m.at}-${i}`}
                    tabIndex={0}
                    data-review-reminder={m.alert_id ?? ""}
                    aria-label={m.message}
                    {...point(d, at, <ReminderSummary m={m} />)}
                    className="absolute top-1/2 z-[1] -translate-x-1/2 -translate-y-1/2 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ink"
                    style={{ left: `${x(at)}%` }}
                  >
                    <span
                      style={{
                        ...nth(di + i),
                        background: m.important ? TINT.amber.ink : TINT.amber.bg,
                        color: m.important ? "#fff" : TINT.amber.text,
                        opacity: m.done ? 1 : 0.7,
                      }}
                      className="review-pop grid size-[18px] place-items-center rounded-full border-2 border-white shadow-[0_1px_4px_rgba(0,0,0,0.15)]"
                    >
                      <Bell aria-hidden className="size-2.5" strokeWidth={2.5} />
                    </span>
                  </span>
                ))}
              {d === today && nowMin >= from && nowMin <= to && (
                <span aria-hidden className="review-fade pointer-events-none absolute inset-y-0 z-[2] w-px bg-ink/50" style={{ left: `${x(nowMin)}%` }}>
                  <span className="absolute -top-1 left-1/2 size-[7px] -translate-x-1/2 rounded-full bg-ink" />
                </span>
              )}
              {hover?.day === d && (
                <div
                  role="tooltip"
                  className={`animate-pop pointer-events-none absolute z-20 w-[240px] -translate-x-1/2 rounded-xl border border-line bg-white p-3 text-[12.5px] shadow-[0_8px_24px_rgba(0,0,0,0.12)] ${
                    di < days.length / 2 ? "top-full mt-2" : "bottom-full mb-2"
                  }`}
                  style={{ left: `clamp(120px, ${x(hover.at)}%, calc(100% - 120px))` }}
                >
                  {hover.card}
                </div>
              )}
            </div>
            <span className={`text-right tabular-nums ${secs >= 60 ? "" : "text-faint"}`}>{secs >= 60 ? formatDuration(t, secs) : "—"}</span>
          </div>
        );
      })}
      <div aria-hidden className="grid grid-cols-[52px_minmax(0,1fr)_56px] gap-3 text-[11px] text-muted">
        <span />
        <div className="relative h-4">
          {hours.map((h) => (
            <span key={h} className="absolute -translate-x-1/2 whitespace-nowrap tabular-nums" style={{ left: `${x(h)}%` }}>
              {t("duration.h", { h: h / 60 })}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

/** A session in a few lines: what, when, how it went, where, and its notes. */
function SessionSummary({ s, title, space }: { s: Session; title: string; space: string | undefined }) {
  const { t } = useI18n();
  const worked = workedSecs(s);
  return (
    <div className="flex flex-col gap-1">
      <span className="flex items-center gap-2 text-[13px] font-medium text-ink">
        <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: TINT[toneOf(s)].ink }} />
        <span className="truncate">{title}</span>
      </span>
      <span className="text-muted">
        {s.start && s.end ? `${s.start}–${s.end}` : t("session.anyTime")} · {t(`session.state.${s.state}`)}
      </span>
      {worked >= 60 && <span className="text-muted">{t("review.workedFor", { time: formatDuration(t, worked) })}</span>}
      {space && <span className="truncate text-muted"># {space}</span>}
      {s.pages.length > 0 && (
        <ul className="mt-1 flex flex-col gap-0.5 border-t border-line pt-1.5">
          {s.pages.slice(0, 3).map((p) => (
            <li key={p.id} className="flex min-w-0 items-center gap-1.5">
              <FileText aria-hidden className="size-3 shrink-0 text-muted" />
              <span className="truncate">{p.title || t("common.untitled")}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A reminder in a few lines: what, when it was done or is due, and its note. */
function ReminderSummary({ m }: { m: DayMark }) {
  const { t } = useI18n();
  const time = m.at.slice(11, 16);
  return (
    <div className="flex flex-col gap-1">
      <span className="flex items-start gap-2 text-[13px] font-medium text-ink">
        <Bell aria-hidden className="mt-0.5 size-3.5 shrink-0" style={{ color: TINT.amber.ink }} />
        <span className="line-clamp-2">{m.message}</span>
      </span>
      <span className="text-muted">
        {t(m.done ? "review.reminderDone" : "review.reminderDue", { time })}
        {m.important && ` · ${t("review.reminderImportant")}`}
      </span>
      {m.page_title && (
        <span className="mt-1 flex min-w-0 items-center gap-1.5 border-t border-line pt-1.5">
          <FileText aria-hidden className="size-3 shrink-0 text-muted" />
          <span className="truncate">{m.page_title}</span>
        </span>
      )}
    </div>
  );
}

const STATE_TONE: Record<string, string> = {
  done: "bg-ok-bg text-ok",
  stopped: "bg-soft text-muted",
  skipped: "bg-soft text-muted",
  missed: "bg-warn-bg text-warn",
  running: "bg-ok-bg text-ok",
  paused: "bg-warn-bg text-warn",
};

/** What happened, day by day (latest first), each day with its time worked. */
function History({ list }: { list: Session[] }) {
  const { t, intl } = useI18n();
  const days = new Map<string, Session[]>();
  for (const s of list) days.set(s.day, [...(days.get(s.day) ?? []), s]);
  const dayName = (d: string) => new Intl.DateTimeFormat(intl, { weekday: "long", day: "numeric", month: "long" }).format(fromIsoDay(d));
  return (
    <div className="flex flex-col">
      {[...days].map(([day, items]) => (
        <div key={day} className="border-t border-line first:border-0">
          <div className="flex items-baseline justify-between bg-side/60 px-5 py-1.5 text-[12px]">
            <span className="font-medium text-muted first-letter:uppercase">{dayName(day)}</span>
            <span className="text-muted tabular-nums">{workedIn(items) >= 60 ? formatDuration(t, workedIn(items)) : ""}</span>
          </div>
          <ul>
            {items.map((s) => {
              const secs = workedSecs(s);
              return (
                <li key={s.id} data-review-session={s.id} className="flex items-center gap-3 border-t border-line/60 px-5 py-2.5 text-[13px] first:border-0">
                  <span className="w-11 shrink-0 text-muted tabular-nums">{s.start ?? "—"}</span>
                  <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: TINT[toneOf(s)].ink }} />
                  <span className="min-w-0 flex-1 truncate font-medium">{s.title}</span>
                  {s.pages.length > 0 && (
                    <span className="hidden min-w-0 items-center gap-3 text-[12px] text-muted md:flex">
                      {s.pages.map((p) => (
                        <NoteLink key={p.id} note={p} className="max-w-[160px]" />
                      ))}
                    </span>
                  )}
                  <span className="w-14 shrink-0 text-right text-muted tabular-nums">{secs >= 60 ? formatDuration(t, secs) : ""}</span>
                  <span className={`w-20 shrink-0 rounded-full px-2 py-0.5 text-center text-[11px] font-medium ${STATE_TONE[s.state] ?? "bg-soft text-muted"}`}>
                    {t(`session.state.${s.state}`)}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}

/**
 * The review: how the time set aside was really spent, over a week or a month, on the
 * whole width of the window. Time worked (against what was planned and the period
 * before), sessions done, missed or skipped; the time per day and per project (the
 * space of the session's first note); how each series held and the highlights. Then,
 * folded: the days hour by hour, and what happened, session by session.
 */
export function ReviewView() {
  const { t, intl, locale } = useI18n();
  const { go } = useRoute();
  const [period, setPeriod] = useState<Period>("week");
  const [offset, setOffset] = useState(0);
  const today = todayIso();
  const days = rangeOf(period, offset);
  const last = days[days.length - 1];
  const before = rangeOf(period, offset - 1);
  const { data: loaded } = useData(() => sessions.list(days[0], last), [days[0], last]);
  const { data: earlier = [] } = useData(() => sessions.list(before[0], before[before.length - 1]), [before[0]]);
  const { data: spaces = [] } = useData(notes.spaces, []);
  const { data: marks = [] } = useData(() => alerts.between(days[0], last), [days[0], last]);
  const loading = loaded === undefined;

  const switchTo = (p: Period) => {
    setPeriod(p);
    setOffset(0);
  };
  useShortcuts({
    calPrev: () => setOffset((o) => o - 1),
    calNext: () => setOffset((o) => Math.min(0, o + 1)),
    calToday: () => setOffset(0),
    calWeek: () => switchTo("week"),
    calMonth: () => switchTo("month"),
  });

  const past = happened(loaded ?? [], today);
  const worked = workedIn(past);
  const workedBefore = workedIn(happened(earlier, today));
  const planned = past.filter((s) => s.state !== "skipped").reduce((sum, s) => sum + plannedMin(s) * 60, 0);
  const counted = past.filter((s) => s.state !== "skipped");
  const done = past.filter((s) => s.state === "done").length;
  const skipped = past.filter((s) => s.state === "skipped").length;
  const missed = past.filter((s) => s.state === "missed").length;

  const projects = new Map<string, Project>();
  const spaceOf = (s: Session) => spaces.find((x) => x.id === s.space_id);
  const keyOf = (s: Session) => String(spaceOf(s)?.id ?? "none");
  for (const s of past) {
    const secs = workedSecs(s);
    if (!secs) continue;
    const space = spaceOf(s);
    const key = keyOf(s);
    const p = projects.get(key) ?? {
      key,
      name: space?.name ?? t("review.noProject"),
      color: (space?.color ?? "gray") as Tone,
      secs: 0,
    };
    p.secs += secs;
    projects.set(key, p);
  }
  const byProject = [...projects.values()].sort((a, b) => b.secs - a.secs);
  // The biggest space at the bottom of every day, as it comes first in the list beside.
  const byDay = days.map((d) =>
    byProject
      .map((p) => ({ key: p.key, color: p.color, secs: workedIn(past.filter((s) => s.day === d && keyOf(s) === p.key)) }))
      .filter((x) => x.secs > 0),
  );
  const series = new Map<number, Series>();
  for (const s of past) {
    if (s.series_id === null || !s.repeat) continue;
    const row = series.get(s.series_id) ?? {
      id: s.series_id,
      title: s.title,
      color: toneOf(s),
      rule: repeatLabel(t, intl, s.repeat),
      list: [],
    };
    row.list.push(s);
    // Named as its latest session is.
    row.title = s.title;
    series.set(s.series_id, row);
  }
  const bySeries = [...series.values()].sort((a, b) => b.list.length - a.list.length || a.title.localeCompare(b.title));
  const history = [...past].sort((a, b) => b.day.localeCompare(a.day) || (b.start ?? "").localeCompare(a.start ?? ""));

  // Highlights: the day worked most, the longest session, the series best kept.
  const daySecs = byDay.map((stack) => stack.reduce((sum, x) => sum + x.secs, 0));
  const bestDay = daySecs.indexOf(Math.max(...daySecs));
  const longest = [...past].sort((a, b) => workedSecs(b) - workedSecs(a))[0];
  const doneIn = (s: Series) => s.list.filter((x) => x.state === "done").length;
  const kept = [...bySeries].sort((a, b) => doneIn(b) / b.list.length - doneIn(a) / a.list.length || doneIn(b) - doneIn(a))[0];
  const highlights = [
    worked >= 60 && {
      label: t("review.bestDay"),
      value: new Intl.DateTimeFormat(intl, period === "week" ? { weekday: "long" } : { weekday: "long", day: "numeric", month: "long" }).format(fromIsoDay(days[bestDay])),
      sub: formatDuration(t, daySecs[bestDay]),
    },
    longest && workedSecs(longest) >= 60 && {
      label: t("review.longest"),
      value: formatDuration(t, workedSecs(longest)),
      sub: longest.title || longest.pages[0]?.title || "",
      tone: toneOf(longest),
    },
    kept && doneIn(kept) > 0 && {
      label: t("review.bestSeries"),
      value: kept.title,
      sub: t("review.seriesDone", { done: doneIn(kept), count: kept.list.length }),
      tone: kept.color,
    },
  ].filter((x) => !!x);

  const range =
    period === "week"
      ? new Intl.DateTimeFormat(locale, { day: "numeric", month: "long" }).formatRange(fromIsoDay(days[0]), fromIsoDay(days[6]))
      : new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(fromIsoDay(days[0]));
  const duration = (n: number) => formatDuration(t, n);

  return (
    <div className="@container flex min-h-full w-full flex-col gap-4 bg-side px-8 py-8">
      <header className="flex flex-wrap items-center gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1 className="font-head text-[28px] font-semibold tracking-[-0.02em]">{t("nav.review")}</h1>
          <p data-review-range className="text-[13px] text-muted first-letter:uppercase">
            {range}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-3">
          <div className="flex items-center gap-1">
            {offset !== 0 && (
              <Button className="animate-pop" title={withKeys(t(period === "week" ? "review.thisWeek" : "review.thisMonth"), "calToday")} aria-keyshortcuts={ariaKeys("calToday")} onClick={() => setOffset(0)}>
                {t(period === "week" ? "review.thisWeek" : "review.thisMonth")}
              </Button>
            )}
            <IconButton
              label={t("calendar.prev")}
              title={withKeys(t("calendar.prev"), "calPrev")}
              aria-keyshortcuts={ariaKeys("calPrev")}
              onClick={() => setOffset((o) => o - 1)}
            >
              <ChevronLeft />
            </IconButton>
            <IconButton
              label={t("calendar.next")}
              title={withKeys(t("calendar.next"), "calNext")}
              aria-keyshortcuts={ariaKeys("calNext")}
              disabled={offset >= 0}
              onClick={() => setOffset((o) => o + 1)}
            >
              <ChevronRight />
            </IconButton>
          </div>
          <Segmented
            label={t("review.period")}
            value={period}
            onChange={switchTo}
            options={(["week", "month"] as const).map((p) => {
              const shortcut = p === "week" ? "calWeek" : "calMonth";
              const name = t(p === "week" ? "calendar.viewWeek" : "calendar.viewMonth");
              return { value: p, label: name, "data-review-period": p, title: withKeys(name, shortcut), "aria-keyshortcuts": ariaKeys(shortcut) };
            })}
          />
        </div>
      </header>

      {/* Keyed by the period: a new one draws itself in again. */}
      <div key={days[0]} className="flex flex-1 flex-col gap-3.5">
        <div className="grid grid-cols-2 gap-3.5 @4xl:grid-cols-4">
          <Kpi
            i={0}
            loading={loading}
            label={t("review.worked")}
            mark={
              <Ring value={planned ? worked / planned : 0} color="var(--color-ink)" i={0}>
                {planned > 0 ? `${Math.round((worked / planned) * 100)} %` : ""}
              </Ring>
            }
            value={<Counted value={worked} format={duration} />}
            sub={planned > 0 ? t("review.ofPlannedTime", { time: formatDuration(t, planned) }) : undefined}
          />
          <Change i={1} loading={loading} now={worked} before={workedBefore} period={period} />
          <Kpi
            i={2}
            loading={loading}
            label={t("review.done")}
            mark={
              <Ring value={counted.length ? done / counted.length : 0} color={TINT.green.ink} i={1}>
                <Check aria-hidden className="size-4 text-ok" strokeWidth={2.5} />
              </Ring>
            }
            value={
              <>
                <Counted value={done} format={String} />
                <span className="text-[19px] text-muted">/{counted.length}</span>
              </>
            }
            sub={counted.length > 0 ? t("review.doneRate", { n: Math.round((done / counted.length) * 100) }) : undefined}
          />
          <Kpi
            i={3}
            loading={loading}
            className={skipped + missed > 0 ? "border-warn-bg bg-[#fffbeb]!" : ""}
            label={t("review.skipped")}
            mark={
              <span
                aria-hidden
                className={`review-pop grid size-14 shrink-0 place-items-center rounded-full ${skipped + missed > 0 ? "bg-warn-bg text-warn" : "bg-soft text-muted"}`}
              >
                <SkipForward className="size-5" strokeWidth={2.25} />
              </span>
            }
            value={<Counted value={skipped + missed} format={String} />}
            sub={skipped + missed > 0 ? t("review.skippedMissed", { skipped, missed }) : undefined}
          />
        </div>

        {!loading && past.length === 0 ? (
          <div data-review-empty className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-line bg-white px-6 py-16 text-center">
            <ChartNoAxesColumn aria-hidden className="size-6 text-muted" strokeWidth={1.75} />
            <p className="font-medium">{t(period === "week" ? "review.emptyWeek" : "review.emptyMonth")}</p>
            <p className="max-w-[380px] text-[13px] text-muted">{t("review.emptyHint")}</p>
            <Button className="mt-2" onClick={() => go({ view: "calendar" })}>
              <CalendarDays aria-hidden className="size-[14px]" />
              {t("today.openCalendar")}
            </Button>
          </div>
        ) : (
          !loading && (
            <div className="grid flex-1 gap-3.5 @4xl:grid-cols-12 @4xl:grid-rows-[minmax(300px,1fr)_auto]">
              <Card i={4} className="@4xl:col-span-8" title={t("review.byDay")} aside={formatDuration(t, worked)}>
                <ByDay days={days} stacks={byDay} today={today} />
              </Card>
              <Card i={5} className="@4xl:col-span-4" title={t("review.byProject")} aside={byProject.length > 0 ? String(byProject.length) : undefined}>
                {byProject.length ? <ByProject projects={byProject} total={worked} /> : <p className="text-[13px] text-muted">{t("review.empty")}</p>}
              </Card>
              {bySeries.length > 0 && (
                <Card i={6} className="@4xl:col-span-7" title={t("review.series")} aside={String(bySeries.length)}>
                  <BySeries series={bySeries} />
                </Card>
              )}
              {highlights.length > 0 && (
                <Card i={7} className={bySeries.length > 0 ? "@4xl:col-span-5" : "@4xl:col-span-12"} title={t("review.highlights")}>
                  <div className="grid auto-cols-fr grid-flow-col gap-2.5">
                    {highlights.map((h, i) => (
                      <Highlight key={h.label} i={8 + i} {...h} />
                    ))}
                  </div>
                </Card>
              )}
            </div>
          )
        )}
      </div>

      {!loading && past.length > 0 && (
        <>
          <Fold data-review-days="" title={t("review.days")} aside={t("review.averageShort", { time: formatDuration(t, worked / Math.max(1, daySecs.filter(Boolean).length)) })}>
            <Days days={days} list={past} marks={marks} spaceName={(id) => spaces.find((sp) => sp.id === id)?.name} today={today} />
          </Fold>
          <Fold data-review-history="" title={t("review.history")} aside={String(history.length)}>
            <History list={history} />
          </Fold>
        </>
      )}
    </div>
  );
}
