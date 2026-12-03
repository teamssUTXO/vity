import { useI18n } from "../i18n";
import { useBump } from "./data";
import { formatDay } from "./dates";
import { canMove, inputOf, moveSession, sessions, type Session } from "./sessions";
import { toast } from "./toast";

/** "3 Dec, 14:00", or the day alone for a session at no set time. */
export const whenLabel = (intl: string, day: string, start: string | null) =>
  start ? `${formatDay(day, intl)}, ${start}` : formatDay(day, intl);

/**
 * Moves a session to a day (and times), then says so with a way back: one that
 * moved can go back where it was; one planned again from its record cannot.
 */
export function useMoveSession() {
  const { t, intl } = useI18n();
  const bump = useBump();
  return (s: Session, day: string, start: string | null, end: string | null) =>
    moveSession(s, day, start, end)
      .then((moved) => {
        toast(
          t("toast.moved", { title: s.title, when: whenLabel(intl, day, start) }),
          canMove(s) ? () => sessions.update(s.id, inputOf(s)) : undefined,
        );
        return moved;
      })
      .finally(bump);
}
