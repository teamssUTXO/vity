// Day-only dates (`YYYY-MM-DD`) are local calendar days, never instants.

const pad = (n: number) => String(n).padStart(2, "0");

/** Local calendar day as `YYYY-MM-DD`. */
export const toIsoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Parses at local noon so the day never shifts with the timezone. */
export const fromIsoDay = (iso: string) => new Date(`${iso}T12:00:00`);

export const todayIso = () => toIsoDay(new Date());

/** Short day label ("2 Dec"). */
export const formatDay = (iso: string, intl: string) =>
  new Intl.DateTimeFormat(intl, { day: "numeric", month: "short" }).format(fromIsoDay(iso));
