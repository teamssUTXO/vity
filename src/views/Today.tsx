import { useCallback, useEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { CalendarDays, CornerDownRight, Plus, TriangleAlert } from "lucide-react";
import { DayAgenda, type AgendaHandle } from "../components/DayAgenda";
import { NoteLink } from "../components/NoteLink";
import { NowCard } from "../components/NowCard";
import { IconButton } from "../components/ui";
import { PlayMenu } from "../components/PlayMenu";
import { SessionEditor, newInput, type EditorOpen, type Slot } from "../components/SessionEditor";
import { useI18n } from "../i18n";
import { alerts, nextTime } from "../lib/alerts";
import type { AppStatus } from "../lib/api";
import { useBump, useData } from "../lib/data";
import { formatDay, todayIso } from "../lib/dates";
import { useRoute } from "../lib/route";
import { useShortcuts } from "../lib/shortcuts";
import { TINT, colorOf, formatDuration, fromMin, inputOf, isActive, sessions, toMin, workedSecs, type Session, type SessionInput } from "../lib/sessions";

const DRAG_START = 5;
const SNAP = 15;

type Dragging = { session: Session; x: number; y: number; start: number | null };

/** "To fit in today": the day's sessions with no set time, waiting for one. */
function FitList({
  list,
  day,
  onOpen,
  onDrag,
  onDrop,
}: {
  list: Session[];
  day: Session[];
  onOpen: (s: Session, anchor: DOMRect) => void;
  onDrag: (d: Dragging | null) => void;
  onDrop: (d: Dragging) => void;
}) {
  const { t, intl } = useI18n();
  const bump = useBump();
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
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
  const up = (e: ReactPointerEvent<HTMLElement>) => {
    const p = press.current;
    press.current = null;
    if (!p) return;
    if (p.dragging && last.current) onDrop(last.current);
    else onOpen(p.s, e.currentTarget.getBoundingClientRect());
    last.current = null;
    onDrag(null);
  };

  const add = async () => {
    const title = draft.trim();
    if (!title) return;
    setDraft("");
    await sessions.create({ ...newInput(todayIso()), title });
    bump();
  };
  const stopAdding = () => {
    setDraft("");
    setAdding(false);
  };

  return (
    <aside className="flex min-h-0 min-w-0 flex-col gap-2.5" aria-labelledby="fit-title">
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
        <input
          autoFocus
          value={draft}
          data-fit-input
          placeholder={t("today.fitAddPlaceholder")}
          aria-label={t("today.fitAdd")}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => !draft.trim() && stopAdding()}
          onKeyDown={(e) => {
            // Enter adds and stays open for the next one; Escape closes.
            if (e.key === "Enter") void add();
            if (e.key === "Escape") {
              e.preventDefault();
              stopAdding();
            }
          }}
          className="h-10 shrink-0 rounded-xl border border-line-strong bg-white px-3 text-[13.5px] outline-none placeholder:text-faint focus:border-ink focus-visible:outline-none"
        />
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
            <span aria-hidden className="mt-[7px] size-2 shrink-0 rounded-full" style={{ background: TINT[colorOf(s)].ink }} />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              {/* Pointer presses open it on release (see `up`); this is for the keyboard. */}
              <button
                type="button"
                onClick={(e) => e.detail === 0 && onOpen(s, e.currentTarget.getBoundingClientRect())}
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
              <PlayMenu session={s} day={day} />
            </span>
          </li>
        ))}
      </ul>
    </aside>
  );
}

export function Today({ status }: { status: AppStatus | null }) {
  const { t, rich, shortcut } = useI18n();
  const { go } = useRoute();
  const bump = useBump();
  const today = todayIso();
  const agenda = useRef<AgendaHandle>(null);
  const [editor, setEditor] = useState<(EditorOpen & { n: number }) | null>(null);
  /** Where the session being edited would go, shown on the day. */
  const [draft, setDraft] = useState<SessionInput | null>(null);
  /** A slot picked on the day while the editor is open. */
  const [slot, setSlot] = useState<Slot | null>(null);
  const [dragging, setDragging] = useState<Dragging | null>(null);
  const { data: loaded } = useData(() => sessions.list(today, today), [today]);
  const list = loaded ?? [];
  const { data: active } = useData(sessions.active, []);
  const { data: upcoming = [] } = useData(() => alerts.list(50), []);
  // One running since yesterday still belongs on today's card.
  const day = active && !list.some((s) => s.id === active.id) ? [...list, active] : list;
  const reminders = upcoming.filter((a) => nextTime(a).slice(0, 10) === today);
  const fit = list.filter((s) => s.state === "planned" && s.start === null);
  /** The day at a glance, as on the calendar: its sessions (skipped ones aside) and the time worked. */
  const counted = list.filter((s) => s.state !== "skipped").length;
  const worked = list.reduce((sum, s) => sum + workedSecs(s), 0);

  const edit = (o: EditorOpen) => {
    setDraft(null);
    setSlot(null);
    setEditor((e) => ({ ...o, n: (e?.n ?? 0) + 1 }));
  };
  const open = (s: Session) => edit({ session: s, input: inputOf(s), pages: s.pages });
  // N: a new session today, to give a time or not.
  useShortcuts({ add: () => edit({ input: newInput(today), pages: [] }) });
  const close = useCallback(() => {
    setEditor(null);
    setDraft(null);
  }, []);
  // A slot picked on the day plans a session there, or moves the one being edited.
  const pick = (day: string, start: string, end: string) =>
    editor ? setSlot((s) => ({ day, start, end, n: (s?.n ?? 0) + 1 })) : edit({ input: newInput(day, start, end), pages: [] });
  /** The session whose times the editor takes; a started one keeps its own, changed on the day. */
  const held = editor?.session && !isActive(editor.session) ? editor.session.id : undefined;
  const ghost =
    dragging?.start != null
      ? { start: dragging.start, end: dragging.start + 60, title: dragging.session.title }
      : draft && draft.day === today && draft.start && draft.end
        ? { start: toMin(draft.start), end: toMin(draft.end), title: draft.title, id: held }
        : null;
  const save = (s: Session, start: string, end: string, ring = s.alert_start) =>
    sessions.update(s.id, { ...inputOf(s), start, end, alert_start: ring }).finally(bump);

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
    save(d.session, fromMin(start), fromMin(Math.min(start + 60, 24 * 60 - 1)), true).catch((e) => console.warn("[vity] session", e));
  };

  return (
    // As tall as the window: the day gets every hour it can show.
    <div className="@container mx-auto flex h-full min-h-[640px] w-full max-w-[1120px] flex-col gap-6 px-10 pt-10 pb-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-head text-[28px] font-semibold tracking-[-0.02em]">{t("today.title")}</h1>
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

      {/* The side column keeps its width, editor or list: the day never resizes. */}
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
            onCreate={pick}
            onOpen={open}
            // The session open in the editor takes its new times there, saved with the rest.
            onChange={(s, start, end) =>
              s.id === held ? setSlot((x) => ({ day: today, start, end, n: (x?.n ?? 0) + 1 })) : save(s, start, end)
            }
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
        {/* The editor takes the place of the list while it is open, beside the day. */}
        {editor ? (
          <SessionEditor
            key={editor.n}
            docked
            open={editor}
            slot={slot}
            onDraft={setDraft}
            onClose={close}
          />
        ) : (
          <FitList list={fit} day={day} onOpen={open} onDrag={track} onDrop={drop} />
        )}
      </div>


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
