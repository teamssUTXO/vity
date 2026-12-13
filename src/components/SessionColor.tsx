import type { SyntheticEvent } from "react";
import { useI18n } from "../i18n";
import { useBump } from "../lib/data";
import { COLORS, TINT, inputOf, sessions, type Color, type Session } from "../lib/sessions";
import { toast } from "../lib/toast";
import { Popover } from "./ui";

function Swatch({
  color,
  label,
  checked,
  onClick,
}: {
  color: Color | "gray";
  label: string;
  checked: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      aria-label={label}
      title={label}
      onClick={onClick}
      style={{ background: TINT[color].bg, color: TINT[color].ink }}
      className={`grid size-[22px] place-items-center rounded-full transition-shadow ${
        checked ? "shadow-[0_0_0_2px_#fff,0_0_0_3.5px_currentColor]" : "hover:shadow-[0_0_0_2px_#fff,0_0_0_3.5px_var(--color-line-strong)]"
      }`}
    >
      <span className="size-2.5 rounded-full" style={{ background: TINT[color].ink }} />
    </button>
  );
}

// Presses on the dot and its choices stay there: the row around it does not drag or open.
const keep = (e: SyntheticEvent) => e.stopPropagation();

/**
 * A session's colour as a dot that opens the colours it can take: its space's
 * first (`auto`, picked as null), then each of them. `picked`: null follows the space.
 */
export function ColorDot({
  picked,
  auto,
  onPick,
  side = "bottom",
  dot = "size-2",
  button = "size-5 -m-1.5",
  className = "",
}: {
  picked: Color | null;
  auto: Color | "gray";
  onPick: (color: Color | null) => void;
  side?: "top" | "bottom";
  /** The dot's size, and its button's: by default a press target larger than the dot, taking the dot's room. */
  dot?: string;
  button?: string;
  /** Where it sits in its row. */
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <span onPointerDown={keep} onPointerUp={keep} onClick={keep} onKeyDown={keep} className={`flex shrink-0 ${className}`}>
      <Popover
        align="left"
        side={side}
        label={t("session.color")}
        className="p-2.5"
        trigger={(p) => (
          <button
            type="button"
            {...p}
            data-session-color={picked ?? "auto"}
            aria-label={t("session.colorChange")}
            title={t("session.colorChange")}
            className={`grid cursor-pointer place-items-center rounded-full transition-colors hover:bg-soft-2 ${button}`}
          >
            <span className={`rounded-full ${dot}`} style={{ background: TINT[picked ?? auto].ink }} />
          </button>
        )}
      >
        {(close) => (
          <div role="radiogroup" aria-label={t("session.color")} className="flex items-center gap-1">
            <Swatch color={auto} label={t("session.colorAuto")} checked={picked === null} onClick={() => (onPick(null), close())} />
            <span aria-hidden className="mx-1 h-5 w-px bg-line" />
            {COLORS.map((c) => (
              <Swatch key={c} color={c} label={t(`color.${c}`)} checked={picked === c} onClick={() => (onPick(c), close())} />
            ))}
          </div>
        )}
      </Popover>
    </span>
  );
}

/** The dot of a saved session: a colour picked is saved at once, for this session only. */
export function SessionColorDot({ session, className }: { session: Session; className?: string }) {
  const { t } = useI18n();
  const bump = useBump();
  const pick = (color: Color | null) => {
    if (color === session.color) return;
    sessions
      .update(session.id, { ...inputOf(session), color })
      .then(() => bump())
      .catch((e) => toast(t("common.failed", { error: String(e) })));
  };
  return <ColorDot picked={session.color} auto={session.space_color ?? "gray"} onPick={pick} className={className} />;
}
