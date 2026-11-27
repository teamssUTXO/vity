import { useEffect, useState } from "react";
import { useI18n } from "../i18n";

const pad = (n: number) => String(n).padStart(2, "0");

/** A local `YYYY-MM-DDTHH:MM[:SS]` as a Date. */
export const localDate = (local: string) => new Date(local.length === 16 ? `${local}:00` : local);

/** Re-renders every 30 s so countdowns stay right. */
export function useMinuteTick() {
  const [, set] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => set((n) => n + 1), 30_000);
    return () => window.clearInterval(t);
  }, []);
}

/** "in 5 min", "in 2 h 15", "in 3 days", or "now". */
export function useCountdown() {
  const { t } = useI18n();
  return (local: string) => {
    const min = Math.round((localDate(local).getTime() - Date.now()) / 60_000);
    if (min <= 0) return t("alerts.now");
    if (min < 60) return t("alerts.inMinutes", { n: min });
    if (min < 24 * 60) {
      const h = Math.floor(min / 60);
      const m = min % 60;
      return t("alerts.inHours", { h, m: m ? pad(m) : "" }).trim();
    }
    return t("alerts.inDays", { n: Math.round(min / (24 * 60)) });
  };
}
