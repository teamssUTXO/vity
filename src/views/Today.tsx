import { useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { CalendarDays, CornerDownRight, FileText, Plus, TriangleAlert } from "lucide-react";
import { DayAgenda, type AgendaHandle } from "../components/DayAgenda";
import { ModuleTiles } from "../components/ModuleTiles";
import { NowCard } from "../components/NowCard";
import { PlayMenu } from "../components/PlayMenu";
import { SessionEditor, newInput, type EditorOpen } from "../components/SessionEditor";
import { useI18n } from "../i18n";
import { alerts, nextTime } from "../lib/alerts";
import type { AppStatus } from "../lib/api";
import { useBump, useData } from "../lib/data";
import { formatDay, fromIsoDay, todayIso } from "../lib/dates";
import { useRoute } from "../lib/route";
import { TINT, colorOf, fromMin, inputOf, sessions, type Session } from "../lib/sessions";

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
  const [draft, setDraft] = useState("");
  const press = useRef<{ x: number; y: number; s: Session; dragging: boolean } | null>(null);
  const last = useRef<Dragging | null>(null);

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

  return (
    <aside className="flex min-w-0 flex-col gap-2.5" aria-labelledby="fit-title">
      <h2 id="fit-title" className="flex items-baseline gap-2 text-[13px] font-medium text-muted">
        {t("today.fit")}
        {list.length > 0 && <span className="text-faint tabular-nums">{list.length}</span>}
      </h2>
      <ul className="flex flex-col gap-1.5">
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
            {/* Pointer presses open it on release (see `up`); this is for the keyboard. */}
            <button
              type="button"
              onClick={(e) => e.detail === 0 && onOpen(s, e.currentTarget.getBoundingClientRect())}
              className="flex min-w-0 flex-1 cursor-[inherit] flex-col gap-0.5 text-left"
            >
              <span className="truncate text-[13.5px] font-medium">{s.title}</span>
              {(s.carried_from || s.pages.length > 0) && (
                <span className="flex min-w-0 items-center gap-2 text-[12px] text-muted">
                  {s.carried_from && (
                    <span title={t("session.carriedHint", { day: formatDay(s.carried_from, intl) })} className="flex shrink-0 items-center gap-1 text-warn">
                      <CornerDownRight aria-hidden className="size-3" />
                      {t("session.carried", { day: formatDay(s.carried_from, intl) })}
                    </span>
                  )}
                  {s.pages.length > 0 && (
                    <span className="flex min-w-0 items-center gap-1">
                      <FileText aria-hidden className="size-3 shrink-0" />
                      <span className="truncate">{s.pages.map((p) => p.title || t("common.untitled")).join(", ")}</span>
                    </span>
                  )}
                </span>
              )}
            </button>
            {/* Its own popover: presses inside it are not a drag of the row. */}
            <span onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
              <PlayMenu session={s} day={day} />
            </span>
          </li>
        ))}
      </ul>
      <label className="flex h-9 cursor-text items-center gap-2.5 rounded-xl px-3 text-faint transition-colors hover:text-muted">
        <Plus aria-hidden className="size-[15px] shrink-0" strokeWidth={1.8} />
        <input
          value={draft}
          data-fit-input
          placeholder={t("today.fitAdd")}
          aria-label={t("today.fitAdd")}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void add();
            if (e.key === "Escape" && draft) {
              e.preventDefault();
              setDraft("");
            }
          }}
          className="min-w-0 flex-1 bg-transparent text-[13.5px] text-ink outline-none placeholder:text-[13px] placeholder:text-faint focus-visible:outline-none"
        />
      </label>
      <p className="px-1 text-[12px] leading-snug text-faint">{list.length ? t("today.fitHint") : t("today.fitEmpty")}</p>
    </aside>
  );
}

export function Today({ status }: { status: AppStatus | null }) {
  const { t, rich, shortcut, locale } = useI18n();
  const { go } = useRoute();
  const bump = useBump();
  const today = todayIso();
  const agenda = useRef<AgendaHandle>(null);
  const [editor, setEditor] = useState<EditorOpen | null>(null);
  const [dragging, setDragging] = useState<Dragging | null>(null);
  const { data: list = [] } = useData(() => sessions.list(today, today), [today]);
  const { data: active } = useData(sessions.active, []);
  const { data: upcoming = [] } = useData(() => alerts.list(50), []);
  // One running since yesterday still belongs on today's card.
  const day = active && !list.some((s) => s.id === active.id) ? [...list, active] : list;
  const reminders = upcoming.filter((a) => nextTime(a).slice(0, 10) === today);
  const fit = list.filter((s) => s.state === "planned" && s.start === null);

  const open = (s: Session, anchor?: DOMRect) => setEditor({ session: s, input: inputOf(s), pages: s.pages, anchor });
  const save = (s: Session, start: string, end: string, ring = s.alert_start) =>
    sessions
      .update(s.id, { ...inputOf(s), start, end, alert_start: ring })
      .catch((e) => console.warn("[vity] session", e))
      .finally(bump);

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
    void save(d.session, fromMin(start), fromMin(Math.min(start + 60, 24 * 60 - 1)), true);
  };

  const dateLabel = new Intl.DateTimeFormat(locale, { weekday: "long", day: "numeric", month: "long" }).format(fromIsoDay(today));

  return (
    <div className="@container mx-auto flex w-full max-w-[1120px] flex-col gap-6 px-10 py-10">
      <header className="flex flex-wrap items-end gap-x-3 gap-y-1">
        <h1 className="font-head text-[28px] font-semibold tracking-[-0.02em]">{t("today.title")}</h1>
        <span className="pb-1 text-[14px] text-muted first-letter:uppercase">{dateLabel}</span>
        <button
          type="button"
          onClick={() => go({ view: "calendar" })}
          className="mb-0.5 ml-auto flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-muted hover:bg-soft hover:text-ink"
        >
          <CalendarDays aria-hidden className="size-3.5" />
          {t("today.openCalendar")}
        </button>
      </header>

      {status && !status.hotkey.registered && (
        <div role="alert" className="flex items-start gap-2.5 rounded-xl bg-warn-bg px-4 py-3 text-[13px] text-warn">
          <TriangleAlert aria-hidden className="mt-px size-4 shrink-0" />
          <span>{rich("today.hotkeyConflict", { key: <kbd>{shortcut(status.hotkey.shortcut)}</kbd> })}</span>
        </div>
      )}

      <NowCard day={day} />

      <div className="grid grid-cols-1 gap-6 @[760px]:grid-cols-[minmax(0,1fr)_250px]">
        <section aria-label={t("today.agenda")} className="flex min-w-0 flex-col gap-2">
          <DayAgenda
            ref={agenda}
            day={today}
            isToday
            list={list}
            reminders={reminders}
            ghost={dragging?.start != null ? { start: dragging.start, end: dragging.start + 60, title: dragging.session.title } : null}
            onCreate={(day, start, end, anchor) => setEditor({ input: newInput(day, start, end), pages: [], anchor })}
            onOpen={open}
            onChange={(s, start, end) => void save(s, start, end)}
          />
          <p className="px-1 text-[12px] text-faint">{t("today.newHint")}</p>
        </section>
        <FitList list={fit} day={day} onOpen={open} onDrag={track} onDrop={drop} />
      </div>

      <ModuleTiles />
      <p className="text-[13px] text-faint">{t("today.hint")}</p>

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
      {editor && <SessionEditor key={editor.session?.id ?? "new"} open={editor} onClose={() => setEditor(null)} />}
    </div>
  );
}
