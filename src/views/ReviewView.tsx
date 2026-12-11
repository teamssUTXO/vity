import { useState } from "react";
import type { ReactNode } from "react";
import { ArrowDownRight, ArrowUpRight, CalendarDays, ChartNoAxesColumn, ChevronLeft, ChevronRight } from "lucide-react";
import { NoteLink } from "../components/NoteLink";
import { Button, IconButton, Segmented } from "../components/ui";
import { useI18n } from "../i18n";
import { useData } from "../lib/data";
import { formatDay, fromIsoDay, toIsoDay, todayIso } from "../lib/dates";
import { notes } from "../lib/notes";
import { useRoute } from "../lib/route";
import { TINT, formatDuration, repeatLabel, sessions, toMin, workedSecs, type Color, type Session } from "../lib/sessions";
import { ariaKeys, useShortcuts, withKeys } from "../lib/shortcuts";

type Period = "week" | "month";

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

/** A titled card of the review. */
function Card({ title, aside, children, className = "" }: { title: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`flex min-w-0 flex-col gap-4 rounded-2xl border border-line bg-white p-5 ${className}`}>
      <header className="flex items-baseline justify-between gap-3">
        <h2 className="text-[13px] font-medium text-muted">{title}</h2>
        {aside && <span className="text-[12px] text-muted tabular-nums">{aside}</span>}
      </header>
      {children}
    </section>
  );
}

function Tile({ label, value, sub, loading }: { label: string; value: ReactNode; sub?: ReactNode; loading: boolean }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-2xl border border-line bg-white px-4 py-3.5">
      <span className="text-[12px] text-muted">{label}</span>
      {loading ? (
        <span aria-hidden className="h-[26px] w-20 animate-pulse rounded-md bg-soft-2" />
      ) : (
        <span className="font-head text-[26px] leading-none font-semibold tracking-[-0.02em] tabular-nums">{value}</span>
      )}
      <span className="min-h-[18px] text-[12px] text-muted">{!loading && sub}</span>
    </div>
  );
}

/** Up or down from the period before, in words and with an arrow; not coloured, the change is not a verdict. */
function Change({ now, before, period }: { now: number; before: number; period: Period }) {
  const { t } = useI18n();
  const delta = now - before;
  if (Math.abs(delta) < 60) return <span className="text-muted">{t(period === "week" ? "review.sameWeek" : "review.sameMonth")}</span>;
  const Arrow = delta > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="inline-flex items-center gap-1">
      <Arrow aria-hidden className="size-3.5" />
      {t(period === "week" ? "review.vsWeek" : "review.vsMonth", {
        delta: `${delta > 0 ? "+" : "−"}${formatDuration(t, Math.abs(delta))}`,
      })}
    </span>
  );
}

type Project = { key: string; name: string; color: Color | "gray"; secs: number };

/** Time worked per project: one bar each, longest first, its share on hover or focus. */
function ByProject({ projects, total }: { projects: Project[]; total: number }) {
  const { t } = useI18n();
  const max = Math.max(...projects.map((p) => p.secs), 1);
  return (
    <ul className="flex flex-col gap-3" aria-label={t("review.byProject")}>
      {projects.map((p) => {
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
                <span className="ml-1.5 text-muted">{share} %</span>
              </span>
            </span>
            <span aria-hidden className="h-1.5 overflow-hidden rounded-full bg-soft">
              <span
                className="block h-full rounded-full transition-[width,filter] duration-500 group-hover:brightness-90"
                style={{ width: `${Math.max(2, (p.secs / max) * 100)}%`, background: TINT[p.color].ink }}
              />
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** One day's time worked in one space. */
type Slice = { key: string; color: Color | "gray"; secs: number };

/**
 * Time worked per day: one column each on a shared baseline, stacked by space in its
 * colour, the day's average as a dashed line. Hover or focus (the arrows move between
 * days) tells the day and the time.
 */
function ByDay({ days, stacks, today }: { days: string[]; stacks: Slice[][]; today: string }) {
  const { t, intl } = useI18n();
  const secs = stacks.map((stack) => stack.reduce((sum, x) => sum + x.secs, 0));
  const [shown, setShown] = useState<number | null>(null);
  /** The one day in the tab order: today, or the first; then the last one visited. */
  const [stop, setStop] = useState(() => Math.max(0, days.indexOf(today)));
  const max = Math.max(...secs, 1);
  const worked = secs.filter((s) => s > 0);
  const average = worked.length ? worked.reduce((a, b) => a + b, 0) / worked.length : 0;
  const week = days.length <= 7;
  const label = (d: string) =>
    week ? new Intl.DateTimeFormat(intl, { weekday: "short" }).format(fromIsoDay(d)) : String(Number(d.slice(8)));
  const focusDay = (i: number) => document.querySelector<HTMLElement>(`[data-review-day="${days[i]}"]`)?.focus();
  return (
    <div className="flex flex-col gap-2">
      {/* The arrows move between days here, not between periods. */}
      <div data-own-keys className="relative flex h-40 items-end gap-[3px] border-b border-line" role="list" aria-label={t("review.byDay")}>
        {average > 0 && (
          <span
            aria-hidden
            title={t("review.average", { time: formatDuration(t, average) })}
            className="pointer-events-none absolute inset-x-0 border-t border-dashed border-line-strong"
            style={{ bottom: `${(average / max) * 100}%` }}
          />
        )}
        {days.map((d, i) => (
          <div
            key={d}
            role="listitem"
            tabIndex={i === Math.min(stop, days.length - 1) ? 0 : -1}
            data-review-day={d}
            aria-label={`${formatDay(d, intl)}: ${formatDuration(t, secs[i])}`}
            className="group flex h-full flex-1 cursor-default items-end justify-center rounded-t-md outline-offset-2"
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
            <span
              className={`flex w-full max-w-7 flex-col-reverse gap-px overflow-hidden rounded-t-[4px] transition-[height,filter] duration-500 ${
                shown === i ? "brightness-90" : ""
              }`}
              style={{ height: secs[i] ? `${Math.max(3, (secs[i] / max) * 100)}%` : 0 }}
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
      <div className="flex gap-[3px] text-[10.5px] text-muted capitalize">
        {days.map((d, i) => (
          <span key={d} className={`flex-1 text-center ${d === today ? "font-semibold text-ink" : ""}`}>
            {week || i % 5 === 0 || d === today ? label(d) : ""}
          </span>
        ))}
      </div>
    </div>
  );
}

type Series = { id: number; title: string; color: Color | "gray"; rule: string; list: Session[] };

/** How each series held over the period: one mark per session, filled when done. */
function BySeries({ series }: { series: Series[] }) {
  const { t, intl } = useI18n();
  return (
    <ul className="-my-2.5 flex flex-col" aria-label={t("review.series")}>
      {series.map((s) => {
        const done = s.list.filter((x) => x.state === "done").length;
        const secs = workedIn(s.list);
        const ink = TINT[s.color].ink;
        return (
          <li
            key={s.id}
            data-review-series={s.id}
            className="grid grid-cols-[minmax(0,180px)_minmax(0,1fr)_auto] items-center gap-4 border-b border-line py-2.5 text-[13px] last:border-0"
          >
            <span className="flex min-w-0 flex-col">
              <span className="truncate font-medium">{s.title}</span>
              <span className="truncate text-[12px] text-muted">{s.rule}</span>
            </span>
            <span className="flex flex-wrap items-center gap-1">
              {s.list.map((x) => (
                <span
                  key={x.id}
                  role="img"
                  aria-label={`${formatDay(x.day, intl)}: ${t(`session.state.${x.state}`)}`}
                  title={`${formatDay(x.day, intl)} · ${t(`session.state.${x.state}`)}`}
                  className="size-3 rounded-full border-2"
                  style={
                    x.state === "done"
                      ? { background: ink, borderColor: ink }
                      : x.state === "stopped"
                        ? { borderColor: ink }
                        : { borderColor: x.state === "missed" ? "var(--color-warn)" : "var(--color-line-strong)" }
                  }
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

const STATE_TONE: Record<string, string> = {
  done: "bg-ok-bg text-ok",
  stopped: "bg-soft text-muted",
  skipped: "bg-soft text-muted",
  missed: "bg-warn-bg text-warn",
  running: "bg-ok-bg text-ok",
  paused: "bg-warn-bg text-warn",
};

/** What happened, day by day (latest first), each day with its time worked. */
function History({ list, spaces }: { list: Session[]; spaces: { id: number; color: string | null }[] }) {
  const { t, intl } = useI18n();
  const days = new Map<string, Session[]>();
  for (const s of list) days.set(s.day, [...(days.get(s.day) ?? []), s]);
  const dayName = (d: string) => new Intl.DateTimeFormat(intl, { weekday: "long", day: "numeric", month: "long" }).format(fromIsoDay(d));
  return (
    <div className="-mx-5 -mb-5 flex flex-col">
      {[...days].map(([day, items]) => (
        <div key={day} className="border-t border-line first:border-0">
          <div className="flex items-baseline justify-between bg-side/60 px-5 py-1.5 text-[12px]">
            <span className="font-medium text-muted first-letter:uppercase">{dayName(day)}</span>
            <span className="text-muted tabular-nums">{workedIn(items) >= 60 ? formatDuration(t, workedIn(items)) : ""}</span>
          </div>
          <ul>
            {items.map((s) => {
              const space = spaces.find((x) => x.id === s.space_id);
              const color = (s.color ?? space?.color ?? "gray") as Color | "gray";
              const secs = workedSecs(s);
              return (
                <li key={s.id} data-review-session={s.id} className="flex items-center gap-3 border-t border-line/60 px-5 py-2.5 text-[13px] first:border-0">
                  <span className="w-11 shrink-0 text-muted tabular-nums">{s.start ?? "—"}</span>
                  <span aria-hidden className="size-2 shrink-0 rounded-full" style={{ background: TINT[color].ink }} />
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
 * The review: how the time set aside was really spent, over a week or a month.
 * Time worked (against the period before) and planned, sessions done, missed or
 * skipped; the time per day and per project (the space of the session's first
 * note); how each series held; then what happened, day by day.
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
  const skipped = past.filter((s) => s.state === "skipped" || s.state === "missed").length;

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
      color: (space?.color ?? "gray") as Color | "gray",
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
    const space = spaces.find((x) => x.id === s.space_id);
    const row = series.get(s.series_id) ?? {
      id: s.series_id,
      title: s.title,
      color: (s.color ?? space?.color ?? "gray") as Color | "gray",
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

  const range =
    period === "week"
      ? new Intl.DateTimeFormat(locale, { day: "numeric", month: "long" }).formatRange(fromIsoDay(days[0]), fromIsoDay(days[6]))
      : new Intl.DateTimeFormat(locale, { month: "long", year: "numeric" }).format(fromIsoDay(days[0]));

  return (
    <div className="mx-auto flex w-full max-w-[960px] flex-col gap-6 px-10 py-10">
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

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile loading={loading} label={t("review.worked")} value={formatDuration(t, worked)} sub={<Change now={worked} before={workedBefore} period={period} />} />
        <Tile
          loading={loading}
          label={t("review.planned")}
          value={formatDuration(t, planned)}
          sub={planned > 0 ? t("review.ofPlanned", { n: Math.round((worked / planned) * 100) }) : undefined}
        />
        <Tile
          loading={loading}
          label={t("review.done")}
          value={`${done}/${counted.length}`}
          sub={counted.length > 0 ? t("review.doneRate", { n: Math.round((done / counted.length) * 100) }) : undefined}
        />
        <Tile loading={loading} label={t("review.skipped")} value={skipped} />
      </div>

      {!loading && past.length === 0 ? (
        <div data-review-empty className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-line px-6 py-16 text-center">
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
          <>
            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
              <Card title={t("review.byDay")} aside={formatDuration(t, worked)}>
                <ByDay days={days} stacks={byDay} today={today} />
              </Card>
              <Card title={t("review.byProject")} aside={byProject.length > 0 ? String(byProject.length) : undefined}>
                {byProject.length ? <ByProject projects={byProject} total={worked} /> : <p className="text-[13px] text-muted">{t("review.empty")}</p>}
              </Card>
            </div>

            {bySeries.length > 0 && (
              <Card title={t("review.series")} aside={String(bySeries.length)}>
                <BySeries series={bySeries} />
              </Card>
            )}

            <Card title={t("review.history")} aside={String(history.length)}>
              <History list={history} spaces={spaces} />
            </Card>
          </>
        )
      )}
    </div>
  );
}
