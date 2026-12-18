import { useState } from "react";
import { Play } from "lucide-react";
import { useI18n } from "../i18n";
import { useBump } from "../lib/data";
import { formatDuration, fromMin, isActive, nowMin, sessions, toMin, workedSecs, type Session } from "../lib/sessions";
import { TimePicker } from "./TimePicker";
import { Button, Popover } from "./ui";

const LENGTHS = [30, 60, 90];
const LAST = 24 * 60 - 1;

type Choice = { until: number; label: string; sub: string; over: string | null };

/**
 * ▶ on a session for the day with no set time: asks until when, then starts it
 * now, so it gets its place on the day. The first choice stops before the next
 * session; others may run into it, and say so.
 */
export function PlayMenu({ session, day, around }: { session: Session; day: Session[]; around?: string }) {
  const { t } = useI18n();
  const bump = useBump();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Whole minutes, like the start it will get.
  const now = Math.floor(nowMin());
  const later = day.filter((s) => s.id !== session.id && s.state === "planned" && s.start && toMin(s.start) > now);
  const next = later.sort((a, b) => toMin(a.start!) - toMin(b.start!))[0];
  const running = day.find((s) => s.id !== session.id && isActive(s));
  const dur = (min: number) => formatDuration(t, min * 60);
  const overlap = (until: number) => later.find((s) => toMin(s.start!) < until)?.title ?? null;

  const choices: Choice[] = [];
  if (next) {
    const until = toMin(next.start!);
    choices.push({ until, label: t("play.untilTime", { time: next.start! }), sub: t("play.beforeNext", { dur: dur(until - now), title: next.title }), over: null });
  }
  for (const len of LENGTHS) {
    const until = now + len;
    if (until > LAST || choices.some((c) => c.until === until)) continue;
    const over = overlap(until);
    choices.push({ until, label: dur(len), sub: over ? t("play.overlap", { title: over }) : `→ ${fromMin(until)}`, over });
  }
  const [picked, setPicked] = useState(0);
  const [other, setOther] = useState(fromMin(Math.min(now + 60, LAST)));
  const custom = picked === choices.length;
  const until = custom ? toMin(other) : choices[picked]?.until;

  const go = async (close: () => void) => {
    if (busy || until === undefined) return;
    setBusy(true);
    setError("");
    try {
      await sessions.start(session.id, fromMin(until));
      bump();
      close();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Popover
      align="right"
      around={around}
      label={t("play.untilShort")}
      className="w-[300px] p-3"
      trigger={(p) => (
        <button
          type="button"
          {...p}
          aria-label={t("play.start", { title: session.title })}
          title={t("play.start", { title: session.title })}
          data-session-play={session.id}
          onPointerDown={(e) => e.stopPropagation()}
          className="grid size-7 shrink-0 place-items-center rounded-full text-muted transition-colors hover:bg-ink hover:text-white"
        >
          <Play className="size-3.5 translate-x-px" fill="currentColor" />
        </button>
      )}
    >
      {(close) => (
        <div
          className="flex flex-col gap-3"
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.target as HTMLElement).getAttribute("aria-expanded") !== "true") {
              e.preventDefault();
              void go(close);
            }
          }}
        >
          <div className="flex flex-col gap-0.5">
            <span className="truncate font-head text-[15px] font-semibold">{session.title}</span>
            <span className="text-[12px] text-muted">{t("play.until", { time: fromMin(now) })}</span>
          </div>
          <div role="radiogroup" aria-label={t("play.until", { time: fromMin(now) })} className="flex flex-wrap gap-1.5">
            {choices.map((c, i) => {
              const on = picked === i;
              return (
                <button
                  key={c.until}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  data-play-choice={fromMin(c.until)}
                  onClick={() => setPicked(i)}
                  className={`flex max-w-full min-w-0 cursor-pointer flex-col rounded-xl px-2.5 py-1.5 text-left transition-colors ${
                    on ? "bg-ink text-white" : c.over ? "bg-warn-bg text-ink hover:bg-[#fdecb5]" : "bg-soft text-ink hover:bg-soft-2"
                  }`}
                >
                  <span className="text-[13px] font-medium tabular-nums">{c.label}</span>
                  <span className={`truncate text-[11px] ${on ? "text-white/70" : c.over ? "text-warn" : "text-muted"}`}>{c.sub}</span>
                </button>
              );
            })}
            <button
              type="button"
              role="radio"
              aria-checked={custom}
              onClick={() => setPicked(choices.length)}
              className={`cursor-pointer rounded-xl px-2.5 py-1.5 text-[13px] font-medium transition-colors ${custom ? "bg-ink text-white" : "bg-soft hover:bg-soft-2"}`}
            >
              {t("play.other")}
            </button>
          </div>
          {custom && (
            <div className="flex items-center gap-2 text-[13px] text-muted">
              {t("session.to")}
              <TimePicker value={other} aria-label={t("session.to")} onChange={setOther} />
              {overlap(toMin(other)) && <span className="truncate text-[12px] text-warn">{t("play.overlap", { title: overlap(toMin(other))! })}</span>}
            </div>
          )}
          {running && (
            <p className="rounded-lg bg-warn-bg px-2.5 py-2 text-[12px] text-warn">
              {t("play.endsCurrent", { title: running.title, dur: formatDuration(t, workedSecs(running)) })}
            </p>
          )}
          {error && <p role="alert" className="text-[12px] text-danger">{error}</p>}
          <div className="flex justify-end gap-2">
            <Button onClick={close}>{t("common.cancel")}</Button>
            <Button variant="primary" data-play-go disabled={busy || until === undefined || until <= now} onClick={() => void go(close)}>
              <Play className="size-3" fill="currentColor" />
              {t("play.go")}
            </Button>
          </div>
        </div>
      )}
    </Popover>
  );
}
