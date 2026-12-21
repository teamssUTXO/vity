/**
 * The film's story: Alex, on Monday 11 January 2027. Everything shown is made up.
 */
/** The moment of a day of that week (Monday is 11), Paris time. */
export const on = (day, time) => Date.parse(`2027-01-${day}T${time}+01:00`);

/** The answers the app's in-memory backend does not have. */
export const commands = () => ({
  get_locale: () => "fr",
  get_app_status: () => ({ version: "0.1.1", dev: true, db_path: "", hotkey: { shortcut: "Alt+Space", label: "Alt+Space", registered: true, error: null }, autostart_enabled: true }),
  onboarding_get: () => null,
  profile_get: () => ({ first_name: "Alex", last_name: "" }),
  window_ready: () => null,
  updates_check_get: () => false,
  sessions_ringing: () => [],
  alerts_fired: () => [],
  /** A series: the mock makes four weeks of it, the app as far as a calendar looks. Here, to the end of the year. */
  session_create: async (a) => {
    const { mockCall } = await import(window.studioMock);
    if (!a.repeat) return mockCall("session_create", a);
    const day = (n) => {
      const d = new Date(`${a.input.day}T12:00:00`);
      d.setDate(d.getDate() + n);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    };
    const parts = [];
    for (let n = 0; day(n) <= "2027-12-31"; n += 28) parts.push(mockCall("session_create", { ...a, input: { ...a.input, day: day(n) }, repeat: { ...a.repeat, until: "2027-12-31" } }));
    return (await Promise.all(parts))[0];
  },
});

/** Runs in the page: empties the mock's own data and tells the story up to where the scene starts. */
export async function seed(call, { extra = [], past = false, idea = false, running = null, weekDone = false, bank = true }) {
  /** A day of January by its number, or any day written out. */
  const day = (n) => (typeof n === "string" ? n : `2027-01-${String(n).padStart(2, "0")}`);
  for (const s of await call("spaces_list", {})) await call("space_delete", { id: s.id });
  for (const p of await call("pages_list", { scope: "all" })) await call("page_trash", { id: p.id });
  await call("trash_purge", {});
  for (const s of await call("sessions_list", { from: "2020-01-01", to: "2035-01-01" })) await call("session_delete", { id: s.id, following: false });
  for (const a of await call("alerts_list", {})) await call("alert_delete", { id: a.id });
  const space = async (name, icon, color) => {
    const s = await call("space_create", { name });
    await call("space_set_icon", { id: s.id, icon });
    await call("space_set_color", { id: s.id, color });
    return s.id;
  };
  const launch = await space("Lancement", "rocket", "indigo");
  const writing = await space("Écriture", "book-open", "orange");
  const home = await space("Maison", "house", "teal");
  const note = async (title, spaceId, content, status = null, tags = []) => {
    const n = await call("page_create", { spaceId, title });
    await call("page_update", { id: n.id, patch: { content, status, tags } });
    return n.id;
  };
  const N = {};
  N.podcast = await note("Idées de podcast", writing, "Le travail profond, avec l'invité d'un petit studio.", "idea");
  N.trip = await note("Voyage à Lisbonne", home, "Vendredi : Alfama. Samedi : Belém. Dimanche : Sintra.", "idea", ["voyage"]);
  N.shop = await note("Courses", home, "- [ ] Café en grains\n- [ ] Lait d'avoine\n- [x] Citrons");
  N.beta = await note("Retours de la bêta", launch, "Douze réponses pour l'instant.", "active");
  N.report = await note("Rapport de janvier", writing, "Trois pages, pas plus : le problème, la piste choisie, le coût.", "active");
  if (idea) N.idea = await note("L'idée de cette nuit", null, "Commencer la démo par la fin : l'appli finie d'abord, les explications après.\n\n- [ ] En parler à Sam", "idea");
  N.landing = await note("Page d'accueil", launch, "Dire ce que fait l'app en cinq secondes.\n\n- [x] Accroche, premier jet\n- [ ] Captures des trois vues\n- [ ] Relecture avec Sam", "active", ["web"]);
  const plan = (title, d, start = null, end = null, o = {}) =>
    call("session_create", { input: { title, day: day(d), start, end, color: o.color ?? null, page_ids: o.note ? [N[o.note]] : [], alert_start: !!o.ring, alert_end: false } });
  /** Worked from its start to its end. */
  const done = async (title, d, start, end, o) => {
    const s = await plan(title, d, start, end, o);
    studio.at(Date.parse(`${day(d)}T${start}:00+01:00`));
    await call("session_start", { id: s.id });
    studio.at(Date.parse(`${day(d)}T${end}:00+01:00`));
    await call("session_finish", { id: s.id, done: true });
    return s;
  };
  const S = {};
  if (past) {
    await done("Écrire la page d'accueil", 4, "09:30", "11:30", { note: "landing" });
    await done("Retours de la bêta", 5, "10:00", "11:30", { note: "beta" });
    await done("Écrire la page d'accueil", 7, "14:00", "16:00", { note: "landing" });
    await done("Finir le rapport", 8, "09:00", "10:30", { note: "report" });
  }
  await done("Appel d'équipe", 11, "09:00", "09:30", { color: "sky" });
  S.landing = await plan("Écrire la page d'accueil", 11, "10:00", "11:30", { note: "landing", ring: true });
  if (weekDone) {
    await done("Écrire la page d'accueil", 11, "10:00", "11:30", { note: "landing" });
    await call("session_delete", { id: S.landing.id, following: false });
    await done("Retours de la bêta", 11, "14:00", "15:30", { note: "beta" });
    await done("Sport", 11, "18:00", "19:00", { color: "rose" });
    await done("Appeler la banque", 12, "11:00", "11:45", { color: "teal" });
    await done("Finir le rapport", 12, "14:00", "16:30", { note: "report" });
    await done("Préparer la démo", 13, "09:30", "12:00", { note: "landing" });
    await done("Sport", 13, "18:00", "19:00", { color: "rose" });
    await done("Finir le rapport", 14, "09:00", "11:00", { note: "report" });
    await done("Préparer la démo", 14, "14:00", "16:30", { note: "landing" });
    await done("Finir le rapport", 15, "10:00", "12:00", { note: "report" });
    await done("Retours de la bêta", 15, "14:00", "15:00", { note: "beta" });
  } else {
    S.beta = await plan("Retours de la bêta", 11, "14:00", "15:30", { note: "beta" });
    if (bank) S.bank = await plan("Appeler la banque", 11, null, null, { color: "teal" });
    S.report = await plan("Finir le rapport", 11, null, null, { note: "report" });
    await plan("Appel d'équipe", 12, "09:00", "09:30", { color: "sky" });
    await plan("Point avec Sam", 13, "10:00", "11:00", { color: "violet" });
    await plan("Dentiste", 14, "16:30", "17:15", { color: "teal" });
  }
  for (const [title, d, start, end, o] of extra) S[title] = await plan(title, d, start, end, o);
  if (running) {
    studio.at(Date.parse(`${day(11)}T${running}+01:00`));
    await call("session_start", { id: S.landing.id });
  }
  Object.assign(window, { N, S });
}
