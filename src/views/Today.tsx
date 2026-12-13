import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { CalendarDays, CornerDownRight, Plus, TriangleAlert } from "lucide-react";
import { DayAgenda, type AgendaHandle } from "../components/DayAgenda";
import { NoteLink } from "../components/NoteLink";
import { NotePicker } from "../components/NotePicker";
import { NowCard } from "../components/NowCard";
import { IconButton } from "../components/ui";
import { PlayMenu } from "../components/PlayMenu";
import { SessionCard, type CardOpen } from "../components/SessionCard";
import { SessionColorDot } from "../components/SessionColor";
import { SessionEditor } from "../components/SessionEditor";
import { newInput, type EditorOpen, type NoteRef } from "../components/sessionDraft";
import { useI18n } from "../i18n";
import { alerts, nextTime, type Alert } from "../lib/alerts";
import { useMinuteTick } from "../lib/countdown";
import type { AppStatus } from "../lib/api";
import { useBump, useData } from "../lib/data";
import { formatDay, toIsoDay, todayIso } from "../lib/dates";
import { dayLine, type Line } from "../lib/dayline";
import { greeting, onboarding } from "../lib/onboarding";
import { useRoute } from "../lib/route";
import { useShortcuts } from "../lib/shortcuts";
import { TINT, canMove, colorOf, formatDuration, fromMin, inputOf, nowMin, sessions, toMin, workedSecs, type Session, type SessionInput } from "../lib/sessions";
import { useMoveSession } from "../lib/useMoveSession";

const DRAG_START = 5;
const SNAP = 15;

type Dragging = { session: Session; x: number; y: number; start: number | null };

/**
 * "To fit in today": the day's sessions with no set time, waiting for one, to
 * drag onto the day or open; a block of the day dropped on it loses its time
 * (`data-fit-drop`, see DayAgenda).
 */
function FitList({
  list,
  day,
  onOpen,
  onDrag,
  onDrop,
}: {
  list: Session[];
  day: Session[];
  onOpen: (s: Session) => void;
  onDrag: (d: Dragging | null) => void;
  onDrop: (d: Dragging) => void;
}) {
  const { t, intl } = useI18n();
  const bump = useBump();
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const [linked, setLinked] = useState<NoteRef[]>([]);
  const form = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const press = useRef<{ x: number; y: number; s: Session; dragging: boolean } | null>(null);
  const last = useRef<Dragging | null>(null);

  const dragged = useRef(onDrag);
  dragged.current = onDrag;
  // Escape drops a drag on its way: the session stays to fit in.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !press.current) return;
      e.preventDefault();
      press.current = null;
      last.current = null;
      dragged.current(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const down = (e: ReactPointerEvent<HTMLElement>, s: Session) => {
    if (e.button !== 0) return;
    press.current = { x: e.clientX, y: e.clientY, s, dragging: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: ReactPointerEvent) => {
    const p = press.current;
    if (!p) return;
    if (!p.dragging && Math.hypot(e.clientX - p.x, e.clientY - p.y) < DRAG_START) return;
    p.dragging = true;
    last.current = { session: p.s, x: e.clientX, y: e.clientY, start: null };
    onDrag(last.current);
  };
  const up = () => {
    const p = press.current;
    press.current = null;
    if (!p) return;
    if (p.dragging && last.current) onDrop(last.current);
    else onOpen(p.s);
    last.current = null;
    onDrag(null);
  };

  // A note alone names it.
  const add = async () => {
    const title = draft.trim();
    if (!title && !linked.length) return;
    setDraft("");
    setLinked([]);
    field.current?.focus();
    await sessions.create({ ...newInput(todayIso()), title, page_ids: linked.map((p) => p.id) });
    bump();
  };
  const stopAdding = () => {
    setDraft("");
    setLinked([]);
    setAdding(false);
  };

  return (
    <aside
      data-fit-drop
      className="-m-2 flex min-h-0 min-w-0 flex-col gap-2.5 rounded-2xl p-2 outline-2 outline-transparent transition-[background-color,outline-color] outline-dashed data-[drop-over]:bg-info-bg/60 data-[drop-over]:outline-info/50"
      aria-labelledby="fit-title"
    >
      <div className="flex h-7 items-center gap-2">
        <h2 id="fit-title" className="flex-1 text-[13px] font-medium text-muted">
          {t("today.fit")}
        </h2>
        {list.length > 0 && (
          <span data-fit-count className="grid h-5 min-w-5 place-items-center rounded-full bg-soft-2 px-1.5 text-[11.5px] font-medium text-muted tabular-nums">
            {list.length}
          </span>
        )}
        <IconButton label={t("today.fitAdd")} data-fit-add onClick={() => setAdding(true)}>
          <Plus />
        </IconButton>
      </div>
      {adding && (
        <div
          ref={form}
          data-fit-form
          // Enter in a field adds and stays open for the next one (in the notes' search, once
          // its list is closed); Escape closes. Left with nothing in it, it closes too.
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.defaultPrevented && (e.target as HTMLElement).tagName === "INPUT") {
              e.preventDefault();
              void add();
            }
            if (e.key === "Escape") {
              e.preventDefault();
              stopAdding();
            }
          }}
          onBlur={(e) => !form.current?.contains(e.relatedTarget) && !draft.trim() && !linked.length && stopAdding()}
          className="flex shrink-0 flex-col gap-2 rounded-xl border border-line-strong bg-white p-2 focus-within:border-ink"
        >
          <input
            ref={field}
            autoFocus
            value={draft}
            data-fit-input
            placeholder={linked[0]?.title || t("today.fitAddPlaceholder")}
            aria-label={t("today.fitAdd")}
            onChange={(e) => setDraft(e.target.value)}
            className="h-7 bg-transparent px-1 text-[13.5px] outline-none placeholder:text-muted focus-visible:outline-none"
          />
          <NotePicker pages={linked} onChange={setLinked} />
        </div>
      )}
      {list.length === 0 && !adding && (
        <p data-fit-empty className="rounded-xl border border-dashed border-line px-4 py-5 text-center text-[13px] leading-relaxed text-muted">
          {t("today.fitEmpty")}
        </p>
      )}
      <ul className="-mr-1 flex min-h-0 flex-col gap-1.5 overflow-y-auto pr-1">
        {list.map((s) => (
          <li
            key={s.id}
            data-fit={s.id}
            onPointerDown={(e) => down(e, s)}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={() => {
              press.current = null;
              onDrag(null);
            }}
            className="group flex cursor-grab touch-none items-start gap-2.5 rounded-xl border border-line bg-white py-2 pr-1.5 pl-3 transition-[border-color,box-shadow] select-none hover:border-line-strong hover:shadow-[0_2px_8px_-4px_rgba(0,0,0,0.15)] active:cursor-grabbing"
          >
            <SessionColorDot session={s} className="mt-[7px]" />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              {/* Pointer presses open it on release (see `up`); this is for the keyboard. */}
              <button
                type="button"
                onClick={(e) => e.detail === 0 && onOpen(s)}
                className="cursor-[inherit] truncate text-left text-[13.5px] font-medium"
              >
                {s.title}
              </button>
              {(s.carried_from || s.pages.length > 0) && (
                <span className="flex min-w-0 items-center gap-2 text-[12px] text-muted">
                  {s.carried_from && (
                    <span title={t("session.carriedHint", { day: formatDay(s.carried_from, intl) })} className="flex shrink-0 items-center gap-1 text-warn">
                      <CornerDownRight aria-hidden className="size-3" />
                      {t("session.carried", { day: formatDay(s.carried_from, intl) })}
                    </span>
                  )}
                  {s.pages.map((p) => (
                    <NoteLink key={p.id} note={p} className="max-w-[180px]" />
                  ))}
                </span>
              )}
            </div>
            {/* Its own popover: presses inside it are not a drag of the row. */}
            <span onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
              <PlayMenu session={s} day={day} around="[data-fit]" />
            </span>
          </li>
        ))}
      </ul>
    </aside>
  );
}

/** What the day holds, under the greeting (see dayLine); kept current as the minutes go by. */
function DayLineText({ day, reminders }: { day: Session[]; reminders: Alert[] }) {
  const { rich, intl } = useI18n();
  useMinuteTick();
  const now = new Date();
  const today = toIsoDay(now);
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  const wakeDay = toIsoDay(tomorrow);
  const { data: wake = [] } = useData(() => sessions.list(wakeDay, wakeDay), [wakeDay]);
  const { main, extra } = dayLine({ day, wake, reminders, now: { day: today, min: Math.floor(nowMin(now)) } });
  if (!main && !extra) return null;
  const say = ({ key, vars }: Line) =>
    rich(key, {
      ...vars,
      title: <span className="font-medium text-ink">{vars.title}</span>,
      message: <span className="font-medium text-ink">{vars.message}</span>,
      day: vars.day && formatDay(vars.day, intl),
    });
  return (
    <p data-today-line className="mt-1.5 max-w-[640px] text-[16px] text-muted">
      {main && say(main)}
      {main && extra && " "}
      {extra && say(extra)}
    </p>
  );
}

export function Today({ status }: { status: AppStatus | null }) {
  const { t, rich, shortcut } = useI18n();
  const { go } = useRoute();
  const bump = useBump();
  const today = todayIso();
  const agenda = useRef<AgendaHandle>(null);
  /** The card open on a session or an hour, and the full editor it can hand over to. */
  const [card, setCard] = useState<(CardOpen & { n: number }) | null>(null);
  const [full, setFull] = useState<(EditorOpen & { n: number }) | null>(null);
  /** Where the session being planned or changed would go, shown on the day. */
  const [draft, setDraft] = useState<SessionInput | null>(null);
  const [dragging, setDragging] = useState<Dragging | null>(null);
  const { data: loaded } = useData(() => sessions.list(today, today), [today]);
  const list = loaded ?? [];
  const { data: active } = useData(sessions.active, []);
  const { data: upcoming = [] } = useData(() => alerts.list(50), []);
  const { data: profile } = useData(onboarding.profile, []);
  // One running since yesterday still belongs on today's card.
  const day = active && !list.some((s) => s.id === active.id) ? [...list, active] : list;
  const reminders = upcoming.filter((a) => nextTime(a).slice(0, 10) === today);
  const fit = list.filter((s) => s.state === "planned" && s.start === null);
  /** The day at a glance, as on the calendar: its sessions (skipped ones aside) and the time worked. */
  const counted = list.filter((s) => s.state !== "skipped").length;
  const worked = list.reduce((sum, s) => sum + workedSecs(s), 0);

  const openCard = (o: CardOpen) => {
    setFull(null);
    setDraft(o.input);
    setCard((c) => ({ ...o, n: (c?.n ?? 0) + 1 }));
  };
  /** A session's card, by what was pressed: its block, or its row to fit in. */
  const open = (s: Session, anchor: string) => openCard({ session: s, input: inputOf(s), pages: s.pages, anchor });
  // N: a new session today, to give a time or not.
  useShortcuts({ add: () => openCard({ input: newInput(today), pages: [], anchor: "[data-fit-add]" }) });
  const close = useCallback(() => {
    setCard(null);
    setFull(null);
    setDraft(null);
  }, []);
  const more = (o: EditorOpen) => {
    setCard(null);
    setFull((f) => ({ ...o, n: (f?.n ?? 0) + 1 }));
  };
  const moveTo = useMoveSession();
  /** The session open in the card or editor is drawn at the times typed there (a started one, its end). */
  const holder = (card ?? full)?.session;
  const ghost =
    dragging?.start != null
      ? { start: dragging.start, end: dragging.start + 60, title: dragging.session.title }
      : draft && draft.day === today && draft.start && draft.end
        ? { start: toMin(draft.start), end: toMin(draft.end), title: draft.title, id: holder?.id }
        : null;
  // Moved on the day, with a way back; a running one only changes its end.
  const save = (s: Session, start: string, end: string) =>
    canMove(s) ? moveTo(s, today, start, end) : sessions.update(s.id, { ...inputOf(s), start, end }).finally(bump);

  // Dragged from "to fit in": where it would land, an hour long, on the quarter.
  const track = (d: Dragging | null) => {
    if (!d) return setDragging(null);
    const at = agenda.current?.minuteAt(d.x, d.y);
    setDragging({ ...d, start: at == null ? null : Math.floor(at / SNAP) * SNAP });
  };
  const drop = (d: Dragging) => {
    const at = agenda.current?.minuteAt(d.x, d.y);
    if (at == null) return;
    const start = Math.floor(at / SNAP) * SNAP;
    // Given a time, it rings when it starts, like a session planned with one.
    save(d.session, fromMin(start), fromMin(Math.min(start + 60, 24 * 60 - 1))).catch((e) => console.warn("[vity] session", e));
  };

  return (
    // As tall as the window: the day gets every hour it can show.
    <div className="@container mx-auto flex h-full min-h-[640px] w-full max-w-[1120px] flex-col gap-6 px-10 pt-10 pb-6">
      <header className="flex flex-col gap-1">
        {/* The greeting is the title; with no name to greet, the page keeps its own. */}
        <h1 data-today-hello className="font-head text-[40px] leading-[1.1] font-semibold tracking-[-0.03em]">
          {profile?.first_name ? `${t(greeting(), { name: profile.first_name })}.` : t("today.title")}
        </h1>
        <DayLineText day={day} reminders={reminders} />
        {counted > 0 && (
          <p data-today-recap className="text-[13px] text-muted">
            {worked >= 60
              ? t("calendar.recapWorked", { count: counted, time: formatDuration(t, worked) })
              : t(counted === 1 ? "calendar.recapOne" : "calendar.recap", { count: counted })}
          </p>
        )}
      </header>

      {status && !status.hotkey.registered && (
        <div role="alert" className="flex items-start gap-2.5 rounded-xl bg-warn-bg px-4 py-3 text-[13px] text-warn">
          <TriangleAlert aria-hidden className="mt-px size-4 shrink-0" />
          <span>{rich("today.hotkeyConflict", { key: <kbd>{shortcut(status.hotkey.label)}</kbd> })}</span>
        </div>
      )}

      <NowCard day={day} />

      {/* The day and, beside it, what is still to fit in. */}
      <div className="grid min-h-0 flex-1 grid-cols-1 gap-6 @[760px]:grid-cols-[minmax(0,1fr)_320px]">
        <section aria-label={t("today.agenda")} className="flex min-h-[420px] min-w-0 flex-col">
          <DayAgenda
            ref={agenda}
            day={today}
            isToday
            ready={loaded !== undefined}
            list={list}
            reminders={reminders}
            ghost={ghost}
            openId={holder?.id}
            // A slot picked on the hours: a card there.
            onCreate={(day, start, end) => openCard({ input: newInput(day, start, end), pages: [], anchor: "[data-agenda-preview]" })}
            onOpen={(s) => open(s, `[data-agenda] [data-session-block="${s.id}"]`)}
            onChange={save}
            // Dropped on "to fit in", a session keeps its day and loses its time.
            onUnplan={(s) => void moveTo(s, today, null, null).catch((e) => console.warn("[vity] session", e))}
            action={
              <button
                type="button"
                onClick={() => go({ view: "calendar" })}
                className="flex items-center gap-1.5 rounded-md px-2 py-1 text-xs whitespace-nowrap text-muted transition-colors hover:bg-soft hover:text-ink"
              >
                <CalendarDays aria-hidden className="size-3.5" />
                {t("today.openCalendar")}
              </button>
            }
          />
        </section>
        <FitList list={fit} day={day} onOpen={(s) => open(s, `[data-fit="${s.id}"]`)} onDrag={track} onDrop={drop} />
      </div>
      {card && <SessionCard key={card.n} open={card} onClose={close} onMore={more} onDraft={setDraft} day={day} />}
      {full && <SessionEditor key={full.n} open={full} onClose={close} onDraft={setDraft} />}


      {dragging && (
        <div
          aria-hidden
          className="pointer-events-none fixed z-50 flex h-9 max-w-[260px] -translate-x-4 -translate-y-1/2 items-center gap-2 rounded-xl border border-line bg-white px-3 text-[13px] font-medium shadow-[0_8px_24px_rgba(0,0,0,0.12)]"
          style={{ left: dragging.x, top: dragging.y }}
        >
          <span className="size-2 shrink-0 rounded-full" style={{ background: TINT[colorOf(dragging.session)].ink }} />
          <span className="truncate">{dragging.session.title}</span>
        </div>
      )}
    </div>
  );
}
