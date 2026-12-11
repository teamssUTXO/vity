import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type React from "react";
import FullCalendar from "@fullcalendar/react";
import dayGridPlugin from "@fullcalendar/daygrid";
import interactionPlugin from "@fullcalendar/interaction";
import multiMonthPlugin from "@fullcalendar/multimonth";
import frLocale from "@fullcalendar/core/locales/fr";
import type { DatesSetArg, DayCellContentArg, EventContentArg, EventInput } from "@fullcalendar/core";
import { ArrowLeft, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { DayAgenda, WeekAgenda } from "../components/DayAgenda";
import { SessionCard, type CardOpen } from "../components/SessionCard";
import { SessionEditor } from "../components/SessionEditor";
import { newInput, type EditorOpen } from "../components/sessionDraft";
import { SessionList } from "../components/SessionList";
import { Button, Segmented } from "../components/ui";
import { useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { useBump, useData } from "../lib/data";
import { ariaKeys, useShortcuts, withKeys, type ShortcutId } from "../lib/shortcuts";
import { useMoveSession } from "../lib/useMoveSession";
import { fromIsoDay, toIsoDay, todayIso } from "../lib/dates";
import { transition } from "../lib/motion";
import {
  TINT,
  canMove,
  colorOf,
  formatDuration,
  inputOf,
  sessions,
  toMin,
  workedSecs,
  type Session,
  type SessionInput,
} from "../lib/sessions";

/** From widest to closest: Ctrl + wheel up zooms in (to the right), down zooms out. */
const VIEWS = ["multiMonthYear", "dayGridMonth", "week"] as const;
type View = (typeof VIEWS)[number];
const VIEW_LABEL: Record<View, MessageKey> = {
  multiMonthYear: "calendar.viewYear",
  dayGridMonth: "calendar.viewMonth",
  week: "calendar.viewWeek",
};
const VIEW_KEY = "vity.calendarView.v4";
const VIEW_SHORTCUT: Record<View, ShortcutId> = { multiMonthYear: "calYear", dayGridMonth: "calMonth", week: "calWeek" };

/** The seven days (Monday first) of the week holding `day`. */
function weekOf(day: string) {
  const d = fromIsoDay(day);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => {
    const x = new Date(d);
    x.setDate(d.getDate() + i);
    return toIsoDay(x);
  });
}

const shiftDays = (day: string, n: number) => {
  const d = fromIsoDay(day);
  d.setDate(d.getDate() + n);
  return toIsoDay(d);
};

type Motion = "in" | "out" | "next" | "prev";

/**
 * A calendar change, animated by its direction (see styles.css). FullCalendar
 * re-renders right after; a short wait lets the new look show the new view.
 */
const animate = (motion: Motion, change: () => void) => transition(motion, change, 30);

/**
 * Year view sizing: picks 2, 3 or 4 columns and a row height so the twelve months
 * fit in the visible space, with the biggest day cells possible.
 */
const MONTH_CHROME = 54; // title, weekday letters and padding of one mini month
const YEAR_PAD = 20; // padding and border around the months

function fitYear(width: number, height: number) {
  let best = { cols: 4, row: 12, cell: 0 };
  for (const cols of [4, 3, 2]) {
    const cellW = (width - YEAR_PAD) / cols / 7 - 2;
    const row = ((height - YEAR_PAD) / (12 / cols) - MONTH_CHROME) / 6;
    const cell = Math.min(cellW, row);
    if (cell > best.cell) best = { cols, row: Math.max(12, Math.min(28, Math.floor(row))), cell };
  }
  return { cols: best.cols, row: best.row };
}

function useYearFit(body: React.RefObject<HTMLDivElement | null>) {
  const [fit, setFit] = useState({ cols: 4, row: 22 });
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const measure = () => {
      const scroller = el.closest("main");
      const top = el.getBoundingClientRect().top + (scroller?.scrollTop ?? 0);
      const next = fitYear(el.clientWidth, window.innerHeight - top - 16);
      setFit((f) => (f.cols === next.cols && f.row === next.row ? f : next));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [body]);
  return fit;
}

/** The previous or next period: a square button, plain to see beside the title. */
function PeriodArrow(props: { dir: 1 | -1; label: string; title: string; keys: string; onClick: () => void }) {
  const Icon = props.dir < 0 ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      aria-label={props.label}
      title={props.title}
      aria-keyshortcuts={props.keys}
      onClick={props.onClick}
      className="grid size-9 place-items-center rounded-lg border border-line bg-white text-ink transition-colors hover:bg-soft"
    >
      <Icon aria-hidden className="size-5" strokeWidth={2.25} />
    </button>
  );
}

function useStoredView() {
  const [view, setView] = useState<View>(() => {
    try {
      const v = localStorage.getItem(VIEW_KEY) as View | null;
      return v && VIEWS.includes(v) ? v : "dayGridMonth";
    } catch {
      return "dayGridMonth";
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem(VIEW_KEY, view);
    } catch {
      // Not remembered: the calendar opens on the month next time.
    }
  }, [view]);
  return [view, setView] as const;
}

export function CalendarView() {
  const { t, locale, intl } = useI18n();
  const bump = useBump();
  const today = todayIso();
  const cal = useRef<FullCalendar>(null);
  const root = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const yearFit = useYearFit(body);
  const [view, setView] = useStoredView();
  const [selected, setSelected] = useState(today);
  /** The week zoomed on its picked day: that day alone, by the hour, and day by day. */
  const [dayZoom, setDayZoom] = useState(false);
  const inDay = view === "week" && dayZoom;
  const [title, setTitle] = useState("");
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);

  const api = () => cal.current?.getApi();

  /** The card open on a session or a day, and the full editor it can hand over to. */
  const [card, setCard] = useState<(CardOpen & { n: number }) | null>(null);
  const [full, setFull] = useState<(EditorOpen & { n: number }) | null>(null);
  /** What the card or editor holds, as typed: the week draws it where it would go. */
  const [draft, setDraft] = useState<SessionInput | null>(null);
  const openCard = (o: CardOpen) => {
    setFull(null);
    setDraft(o.input);
    setCard((c) => ({ ...o, n: (c?.n ?? 0) + 1 }));
  };
  const close = useCallback(() => {
    setCard(null);
    setFull(null);
    setDraft(null);
  }, []);
  const more = (o: EditorOpen) => {
    setCard(null);
    setFull((f) => ({ ...o, n: (f?.n ?? 0) + 1 }));
  };
  /** A card to plan a session on a day (at these times), by what was pressed. */
  const plan = (anchor: string, day: string, start: string | null = null, end: string | null = null, below = false) => {
    setSelected(day);
    openCard({ input: newInput(day, start, end), pages: [], anchor, below });
  };
  const moveTo = useMoveSession();

  const { data: rangeSessions } = useData(
    () => (range ? sessions.list(range.from, range.to) : Promise.resolve([])),
    [range?.from, range?.to],
  );
  const { data: daySessions } = useData(() => sessions.list(selected, selected), [selected]);
  const week = weekOf(selected);
  const { data: weekSessions } = useData(
    () => (view === "week" ? sessions.list(week[0], week[6]) : Promise.resolve([])),
    [view, week[0]],
  );

  /** Per day: how many sessions there are, and how many are still to do. Skipped ones don't count. */
  const counts = useMemo(() => {
    const m = new Map<string, { open: number; total: number }>();
    for (const s of rangeSessions ?? []) {
      if (s.state === "skipped") continue;
      const c = m.get(s.day) ?? { open: 0, total: 0 };
      c.total += 1;
      if (s.state === "planned" || s.state === "running" || s.state === "paused") c.open += 1;
      m.set(s.day, c);
    }
    return m;
  }, [rangeSessions]);
  /** A session's card, by what was pressed: its chip, its row, its block. */
  const open = (s: Session, anchor: string) => {
    setSelected(s.day);
    openCard({ session: s, input: inputOf(s), pages: s.pages, anchor });
  };

  /** The month shows each day's sessions, those at no set time first, then by the hour. */
  const events = useMemo<EventInput[]>(
    () =>
      (rangeSessions ?? [])
        .filter((s) => s.state !== "skipped")
        .map((s) => ({
          id: String(s.id),
          title: s.title,
          start: s.start ? `${s.day}T${s.start}` : s.day,
          allDay: !s.start,
          // Dragged to another day: only one not yet under way or over.
          startEditable: canMove(s),
          extendedProps: { session: s },
        })),
    [rangeSessions],
  );

  const changeView = (next: View, date = selected) => {
    // The week again, from its day.
    if (next === view) {
      if (dayZoom) animate("out", () => setDayZoom(false));
      return;
    }
    const motion: Motion = VIEWS.indexOf(next) > VIEWS.indexOf(view) ? "in" : "out";
    animate(motion, () => {
      setDayZoom(false);
      // The week is ours; the month and the year are FullCalendar's (mounted back with the view).
      if (next !== "week") api()?.changeView(next, date);
      setView(next);
    });
  };

  const viewRef = useRef(view);
  viewRef.current = view;
  const changeRef = useRef(changeView);
  changeRef.current = changeView;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  /** The day being planned is the day shown, in the month on screen. */
  const follow = (d: SessionInput) => {
    setDraft(d);
    if (d.day === selectedRef.current) return;
    setSelected(d.day);
    if (range && (d.day < range.from || d.day > range.to)) api()?.gotoDate(d.day);
  };


  // Ctrl + wheel zooms between views instead of zooming the whole window.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let acc = 0;
    let last = 0;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const now = performance.now();
      if (now - last < 320) return;
      acc += e.deltaY;
      if (Math.abs(acc) < 40) return;
      const i = VIEWS.indexOf(viewRef.current) + (acc < 0 ? 1 : -1);
      acc = 0;
      last = now;
      if (i >= 0 && i < VIEWS.length) changeRef.current(VIEWS[i]);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  // Year: a month's name opens that month.
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const onClick = (e: MouseEvent) => {
      const title = (e.target as Element).closest(".fc-multimonth-title");
      const first = title?.closest(".fc-multimonth-month")?.querySelector<HTMLElement>("td[data-date]:not(.fc-day-disabled)");
      const date = first?.dataset.date;
      if (!date) return;
      if (selectedRef.current.slice(0, 7) !== date.slice(0, 7)) setSelected(date);
      changeRef.current("dayGridMonth", selectedRef.current.slice(0, 7) === date.slice(0, 7) ? selectedRef.current : date);
    };
    el.addEventListener("click", onClick);
    return () => el.removeEventListener("click", onClick);
  }, []);

  const onDatesSet = (arg: DatesSetArg) => {
    setTitle(arg.view.title);
    const end = new Date(arg.end);
    end.setDate(end.getDate() - 1); // FullCalendar's end is exclusive.
    const next = { from: toIsoDay(arg.start), to: toIsoDay(end) };
    setRange((r) => (r && r.from === next.from && r.to === next.to ? r : next));
  };

  /**
   * Day cell: its number, and in the month a "+" (shown on hover, on its right so the
   * number stays visible) to plan there. In the year, on its corner, how many sessions it has
   * (those still to do, or all of them once done: then grey); the month shows them.
   * Plain HTML, which FullCalendar draws itself: as React content, each of the
   * year's 400 days would be a React portal, and a new year took a second to show.
   */
  const dayCell = (arg: DayCellContentArg) => {
    const n = arg.date.getDate();
    if (arg.view.type !== "multiMonthYear")
      return {
        html: `<span class="vity-day-num">${n}</span><button type="button" class="vity-day-add" aria-label="${t("session.new")}" title="${t("session.new")}">+</button>`,
      };
    const c = counts.get(toIsoDay(arg.date));
    const mark = c ? `<i class="vity-day-mark ${c.open ? "" : "is-done"}" aria-hidden="true">${c.open || c.total}</i>` : "";
    return { html: `<span class="vity-mini-day">${n}${mark}</span>` };
  };
  /** A session in the month: its colour, its time, its title; faded once over. */
  const chip = (arg: EventContentArg) => {
    const s = arg.event.extendedProps.session as Session;
    const over = s.state === "done" || s.state === "stopped" || s.state === "missed";
    return (
      <span
        data-cal-chip={s.id}
        title={s.title}
        className={`vity-chip ${over ? "is-over" : ""} ${s.state === "done" ? "is-done" : ""}`}
        style={{ "--chip": TINT[colorOf(s)].ink, "--chip-bg": TINT[colorOf(s)].bg, "--chip-text": TINT[colorOf(s)].text } as React.CSSProperties}
      >
        {s.start && <span className="vity-chip-time">{s.start}</span>}
        <span className="vity-chip-title">{s.title}</span>
        {s.start && <span className="sr-only">{`, ${s.start} – ${s.end}`}</span>}
      </span>
    );
  };

  const selectedLabel = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" }).format(
    fromIsoDay(selected),
  );
  const dayList = daySessions ?? [];
  const dayCount = dayList.filter((s) => s.state !== "skipped").length;
  const dayWorked = dayList.reduce((sum, s) => sum + workedSecs(s), 0);
  const weekTitle = new Intl.DateTimeFormat(locale, { day: "numeric", month: "long", year: "numeric" }).formatRange(
    fromIsoDay(week[0]),
    fromIsoDay(week[6]),
  );
  /** Back to today: sliding the way the arrows would, when today is in another period. */
  const goToday = () => {
    const back = () => {
      api()?.today();
      setSelected(today);
    };
    const shown = api()?.view;
    const now = fromIsoDay(today);
    const dir =
      inDay ? Math.sign(today.localeCompare(selected))
      : view === "week" ? Math.sign(weekOf(today)[0].localeCompare(week[0]))
      : !shown ? 0
      : now < shown.currentStart ? -1
      : now >= shown.currentEnd ? 1
      : 0;
    if (dir === 0) back();
    else animate(dir > 0 ? "next" : "prev", back);
  };
  useShortcuts({
    calToday: goToday,
    calPrev: () => move(-1),
    calNext: () => move(1),
    calYear: () => changeView("multiMonthYear"),
    calMonth: () => changeView("dayGridMonth"),
    calWeek: () => changeView("week"),
    // A new session on the day picked.
    add: () => plan("[data-cal-new]", selected, null, null, true),
  });
  const move = (dir: 1 | -1) =>
    animate(dir > 0 ? "next" : "prev", () =>
      view === "week" ? setSelected(shiftDays(selected, (inDay ? 1 : 7) * dir)) : dir > 0 ? api()?.next() : api()?.prev(),
    );
  /** The session open in the card or editor is drawn at the times typed there (a started one, its end). */
  const holder = (card ?? full)?.session;
  const ghost =
    draft?.start && draft.end ? { day: draft.day, start: toMin(draft.start), end: toMin(draft.end), title: draft.title, id: holder?.id } : null;
  // Moved on the week, maybe to another day, with a way back; a running one only changes its end.
  const save = (s: Session, start: string, end: string, day: string) =>
    canMove(s) ? moveTo(s, day, start, end) : sessions.update(s.id, { ...inputOf(s), start, end }).finally(bump);

  return (
    <div ref={root} className="mx-auto flex w-full max-w-[1280px] flex-col gap-6 px-10 py-10">
      <div className="flex flex-wrap items-center gap-3">
        {/* Before the period they change: < > 2026. */}
        <div className="flex items-center gap-1">
          <PeriodArrow
            dir={-1}
            label={t(inDay ? "calendar.prevDay" : "calendar.prev")}
            title={withKeys(t(inDay ? "calendar.prevDay" : "calendar.prev"), "calPrev")}
            keys={ariaKeys("calPrev")}
            onClick={() => move(-1)}
          />
          <PeriodArrow
            dir={1}
            label={t(inDay ? "calendar.nextDay" : "calendar.next")}
            title={withKeys(t(inDay ? "calendar.nextDay" : "calendar.next"), "calNext")}
            keys={ariaKeys("calNext")}
            onClick={() => move(1)}
          />
        </div>
        <h1 className="vity-cal-title font-head text-[28px] font-semibold tracking-[-0.02em] first-letter:uppercase">
          {inDay ? selectedLabel : view === "week" ? weekTitle : title}
        </h1>
        <div className="ml-auto flex items-center gap-3">
          <Button
            variant="primary"
            data-cal-new
            title={withKeys(t("session.new"), "add")}
            aria-keyshortcuts={ariaKeys("add")}
            onClick={() => plan("[data-cal-new]", selected, null, null, true)}
          >
            <Plus aria-hidden className="size-[14px]" />
            {t("session.new")}
          </Button>
          {inDay ? (
            <Button data-cal-back onClick={() => changeView("week")}>
              <ArrowLeft aria-hidden className="size-[14px]" />
              {t("calendar.backToWeek")}
            </Button>
          ) : (
            <>
              <Button data-cal-today title={withKeys(t("calendar.today"), "calToday")} aria-keyshortcuts={ariaKeys("calToday")} onClick={goToday}>
                {t("calendar.today")}
              </Button>
              <Segmented
                label={t("calendar.views")}
                title={t("calendar.zoomHint")}
                value={view}
                onChange={changeView}
                options={VIEWS.map((v) => ({
                  value: v,
                  label: t(VIEW_LABEL[v]),
                  "data-view": v,
                  title: withKeys(t(VIEW_LABEL[v]), VIEW_SHORTCUT[v]),
                  "aria-keyshortcuts": ariaKeys(VIEW_SHORTCUT[v]),
                }))}
              />
            </>
          )}
        </div>
      </div>

      <div className="flex min-w-0 flex-wrap items-start gap-8">
        <div className="vity-cal-col">
          {inDay ? (
            <div className="vity-cal-body h-[clamp(420px,72vh,820px)]" data-cal-view="day">
              <DayAgenda
                day={selected}
                isToday={selected === today}
                ready={daySessions !== undefined}
                list={dayList}
                ghost={ghost?.day === selected ? ghost : null}
                openId={holder?.id}
                onCreate={(day, start, end) => plan("[data-agenda-preview]", day, start, end)}
                onOpen={(s) => open(s, `[data-agenda] [data-session-block="${s.id}"]`)}
                onChange={save}
              />
            </div>
          ) : view === "week" ? (
            <div className="vity-cal-body" data-cal-view="week">
              <WeekAgenda
                days={week}
                today={today}
                list={weekSessions ?? []}
                ready={weekSessions !== undefined}
                intl={intl}
                // A day's name: that day alone, the week a step away.
                onPickDay={(d) =>
                  animate("in", () => {
                    setSelected(d);
                    setDayZoom(true);
                  })
                }
                onOpenUntimed={(s) => open(s, `[data-week-untimed="${s.id}"]`)}
                // A slot picked on the hours, or the free space of a day's top row: a card there.
                onCreate={(day, start, end) => plan("[data-agenda-preview]", day, start, end)}
                onAddUntimed={(day) => plan(`[data-week] [data-drop-date="${day}"]`, day)}
                onOpen={(s) => open(s, `[data-session-block="${s.id}"]`)}
                ghost={ghost}
                openId={holder?.id}
                onChange={save}
              />
            </div>
          ) : (
            <div
              ref={body}

              className="vity-cal-body"
              data-cal-view={view}
              style={{ "--vity-year-row": `${yearFit.row}px` } as React.CSSProperties}
            >
              <FullCalendar
                ref={cal}
                plugins={[dayGridPlugin, interactionPlugin, multiMonthPlugin]}
                initialView={view}
                initialDate={selected}
                headerToolbar={false}
                locale={locale === "fr" ? frLocale : "en"}
                firstDay={1}
                height="auto"
                views={{
                  // As many rows as the month has weeks: none all in the next month.
                  dayGridMonth: { fixedWeekCount: false },
                  // Year: the twelve months fit on one screen, four by three.
                  multiMonthYear: {
                    multiMonthMaxColumns: yearFit.cols,
                    multiMonthMinWidth: 1,
                    showNonCurrentDates: false,
                    dayHeaderFormat: { weekday: "narrow" },
                  },
                }}
                // A day is picked: its sessions show beside. Its "+" plans a session there.
                dateClick={(arg) => {
                  const day = toIsoDay(arg.date);
                  if ((arg.jsEvent.target as Element).closest(".vity-day-add")) plan(`.vity-cal-body td[data-date="${day}"] .vity-day-add`, day);
                  else setSelected(day);
                }}
                events={view === "dayGridMonth" ? events : []}
                eventContent={chip}
                eventDidMount={(arg) => arg.el.setAttribute("role", "button")}
                eventOrder="start,title"
                eventDurationEditable={false}
                eventDrop={(arg) => {
                  const s = arg.event.extendedProps.session as Session;
                  const day = toIsoDay(arg.event.start!);
                  setSelected(day);
                  moveTo(s, day, s.start, s.end).catch((e) => {
                    console.warn("[vity] session", e);
                    arg.revert();
                  });
                }}
                dayMaxEvents={3}
                // A session opens its card; "+ n more" picks its day, listed beside.
                eventClick={(arg) => {
                  const s = arg.event.extendedProps.session as Session;
                  open(s, `[data-cal-chip="${s.id}"]`);
                }}
                moreLinkClick={(arg) => {
                  setSelected(toIsoDay(arg.date));
                  return "none" as never;
                }}
                moreLinkContent={(arg) => t("calendar.more", { count: arg.num })}
                dayCellContent={dayCell}
                dayCellClassNames={(arg) => (toIsoDay(arg.date) === selected ? ["vity-selected"] : [])}
                // Every day (of the shown period) accepts day items dragged from the list.
                dayCellDidMount={(arg) => {
                  if (!arg.isDisabled) arg.el.dataset.dropDate = toIsoDay(arg.date);
                }}
                datesSet={onDatesSet}
              />
            </div>
          )}
        </div>

        {/* The day, beside the month or its own hours (under them when narrow). */}
        {(view !== "week" || inDay) && (
          <section className="vity-cal-side">
            <div className="flex w-full flex-col gap-2" data-cal-day>
              {/* Zoomed on the day, its date is already the title. */}
              {!inDay && (
                <h2 className="px-3 font-head text-[20px] font-semibold tracking-[-0.01em] first-letter:uppercase">
                  {selectedLabel}
                </h2>
              )}
              {dayCount > 0 && (
                <p data-cal-recap className="px-3 text-[13px] text-muted">
                  {dayWorked >= 60
                    ? t("calendar.recapWorked", { count: dayCount, time: formatDuration(t, dayWorked) })
                    : t(dayCount === 1 ? "calendar.recapOne" : "calendar.recap", { count: dayCount })}
                </p>
              )}
              <SessionList
                list={dayList}
                onOpen={(s) => open(s, `[data-day-session="${s.id}"]`)}
                onAdd={() => plan("[data-day-add]", selected)}
              />
            </div>
          </section>
        )}
      </div>
      {card && (
        <SessionCard
          key={card.n}
          open={card}
          onClose={close}
          onMore={more}
          onDraft={follow}
          day={card.session?.day === selected ? dayList : undefined}
        />
      )}
      {full && <SessionEditor key={full.n} open={full} onClose={close} onDraft={follow} />}
    </div>
  );
}
