/**
 * The README's pictures, taken from the real app: `pnpm readme:shots`. Runs on the e2e
 * test app (its own data folder, see app.ts), fills it with a made-up week, and saves
 * each view in test-results/readme/<language>/, for scripts/readme_media.py to frame. Today's sessions are placed from the hour it
 * runs (those past midnight left out): it looks best run during the day.
 */
import { mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import type { Color } from "../src/lib/sessions";
import { testApp } from "./app";
import { at, day, expect, invoke, mcp, newNote, newSpace, now, plan, shownWindows, test, windows } from "./fixtures";

type Lang = "en" | "fr";
const OUT = join(import.meta.dirname, "..", "test-results", "readme");
const SIZE = { width: 1280, height: 800 };

/** The made-up person and their week, in each language. */
const DEMO = {
  en: {
    name: "Alex",
    spaces: { launch: "Launch", writing: "Writing", home: "Home" },
    notes: {
      landing: ["Landing page", "## Goal\n\nOne page that says what the app does in five seconds.\n\n- [x] Hero copy, first draft\n- [ ] Screenshots of the three main views\n- [ ] Pricing section\n- [ ] Ask Sam for a review\n\n| Section | Status | Owner |\n| :--- | :--- | :--- |\n| Hero | Draft | Alex |\n| Features | To do | Alex |\n| Pricing | To do | Sam |"],
      feedback: ["Beta feedback", "Twelve answers so far.\n\n- Onboarding is clear\n- People want a dark theme\n- Two asked for an iPhone app"],
      pricing: ["Pricing ideas", "Free for personal use, a one-time licence for teams?"],
      essay: ["Essay: slow productivity", "Do fewer things, work at a natural pace, obsess over quality."],
      lisbon: ["Trip to Lisbon", "## Days\n\n| Day | Plan |\n| :--- | :--- |\n| Friday | Alfama, Miradouro da Graça |\n| Saturday | Belém, pastéis |\n| Sunday | Sintra |"],
      groceries: ["Groceries", "- [ ] Coffee beans\n- [ ] Oat milk\n- [x] Lemons"],
      bank: ["Call the bank", ""],
      podcast: ["Podcast ideas", "An episode on deep work with a guest from a small studio."],
    },
    sessions: { hero: "Hero copy", review: "Review beta feedback", gym: "Gym", standup: "Team call", draft: "Essay draft" },
    reminder: "Send the invoice to Sam",
    client: "Claude",
    ask: { note: "Book the dentist", noteBody: "Thursday or Friday morning." },
  },
  fr: {
    name: "Alex",
    spaces: { launch: "Lancement", writing: "Écriture", home: "Maison" },
    notes: {
      landing: ["Page d'accueil", "## Objectif\n\nUne page qui dit ce que fait l'app en cinq secondes.\n\n- [x] Accroche, premier jet\n- [ ] Captures des trois vues principales\n- [ ] Section tarifs\n- [ ] Demander une relecture à Sam\n\n| Section | État | Qui |\n| :--- | :--- | :--- |\n| Accroche | Brouillon | Alex |\n| Fonctions | À faire | Alex |\n| Tarifs | À faire | Sam |"],
      feedback: ["Retours de la bêta", "Douze réponses pour l'instant.\n\n- La prise en main est claire\n- On demande un thème sombre\n- Deux personnes veulent une app iPhone"],
      pricing: ["Idées de tarifs", "Gratuit pour un usage perso, une licence unique pour les équipes ?"],
      essay: ["Essai : la productivité lente", "Faire moins de choses, à un rythme naturel, en soignant la qualité."],
      lisbon: ["Voyage à Lisbonne", "## Jours\n\n| Jour | Programme |\n| :--- | :--- |\n| Vendredi | Alfama, Miradouro da Graça |\n| Samedi | Belém, pastéis |\n| Dimanche | Sintra |"],
      groceries: ["Courses", "- [ ] Café en grains\n- [ ] Lait d'avoine\n- [x] Citrons"],
      bank: ["Appeler la banque", ""],
      podcast: ["Idées de podcast", "Un épisode sur le travail profond avec l'invité d'un petit studio."],
    },
    sessions: { hero: "Accroche", review: "Lire les retours de la bêta", gym: "Sport", standup: "Appel d'équipe", draft: "Brouillon de l'essai" },
    reminder: "Envoyer la facture à Sam",
    client: "Claude",
    ask: { note: "Prendre rendez-vous chez le dentiste", noteBody: "Jeudi ou vendredi matin." },
  },
} as const;

/** `HH:MM`, `minutes` from now, on a quarter hour. */
const time = (minutes: number) => {
  const d = new Date(now().getTime() + minutes * 60_000);
  d.setMinutes(Math.floor(d.getMinutes() / 15) * 15);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

async function seed(app: Page, lang: Lang) {
  const d = DEMO[lang];
  await invoke(app, "set_locale", { locale: lang });
  await invoke(app, "profile_set", { profile: { first_name: d.name, last_name: "" } });
  const launch = await newSpace(app, d.spaces.launch);
  const writing = await newSpace(app, d.spaces.writing);
  const home = await newSpace(app, d.spaces.home);
  const note = async (key: keyof typeof d.notes, space: { id: number } | null, status: string | null = null, tags: string[] = []) => {
    const [title, content] = d.notes[key];
    const n = await newNote(app, title, space?.id ?? null);
    await invoke(app, "page_update", { id: n.id, patch: { content, status, tags } });
    return n;
  };
  const landing = await note("landing", launch, "active", ["web"]);
  const feedback = await note("feedback", launch, "active");
  await note("pricing", launch, "idea");
  const essay = await note("essay", writing, "active");
  await note("lisbon", home, "idea", ["travel"]);
  const groceries = await note("groceries", home);
  await note("bank", null);
  await note("podcast", null, "idea");

  // A day at set hours, seen at 10:15 (playwright.readme.config.ts): those over are
  // done, the one around now is under way, the rest to come; two to fit in.
  const now = time(0);
  const week: [number, string, string, string, number[], Color | null][] = [
    [-2, d.sessions.standup, "09:30", "10:00", [], "sky"],
    [-2, d.sessions.hero, "10:30", "12:30", [landing.id], null],
    [-1, d.sessions.draft, "09:00", "11:00", [essay.id], null],
    [-1, d.sessions.gym, "18:00", "19:00", [], "rose"],
    [0, d.sessions.standup, "09:00", "09:30", [], "sky"],
    [0, d.sessions.hero, "09:45", "11:30", [landing.id], null],
    [0, d.sessions.draft, "13:30", "15:00", [essay.id], null],
    [0, d.sessions.review, "15:30", "17:00", [feedback.id], null],
    [0, d.sessions.gym, "18:30", "19:30", [], "rose"],
    [1, d.sessions.standup, "09:30", "10:00", [], "sky"],
    [1, d.sessions.hero, "10:30", "12:30", [landing.id], null],
    [2, d.sessions.review, "14:00", "15:30", [feedback.id], null],
    [3, d.sessions.draft, "10:30", "12:00", [essay.id], null],
    [3, d.sessions.gym, "18:00", "19:00", [], "rose"],
  ];
  const done: number[] = [];
  let running: number | null = null;
  for (const [offset, title, start, end, ids, color] of week) {
    // Today's sessions past their hour, and an earlier day's, were done.
    const over = offset < 0 || (offset === 0 && end <= now);
    const s = await plan(app, { title, day: day(offset), start, end, page_ids: ids, color, alert_start: offset >= 0 });
    if (over) done.push(s.id);
    else if (offset === 0 && start <= now) {
      await invoke(app, "session_start", { id: s.id, until: null });
      running = s.id;
    }
  }
  await plan(app, { title: "", page_ids: [groceries.id] });
  await plan(app, { title: d.sessions.draft, page_ids: [essay.id] });
  // A session whose hour has passed cannot be started any more, so the made-up week's
  // past is written as done straight into the run's own database.
  const db = new DatabaseSync(join(testApp().data, "vity-dev.db"));
  const finish = db.prepare("UPDATE sessions SET state = 'done' WHERE id = ?");
  const worked = db.prepare(
    "INSERT INTO session_runs (session_id, started_at, ended_at) SELECT id, day || 'T' || start_time || ':00', day || 'T' || end_time || ':00' FROM sessions WHERE id = ?",
  );
  for (const id of done) {
    finish.run(id);
    worked.run(id);
  }
  // The session under way started at its hour, not when the script started it.
  if (running !== null) {
    db.prepare(
      "UPDATE session_runs SET started_at = (SELECT day || 'T' || start_time || ':00' FROM sessions WHERE id = ?1) WHERE session_id = ?1 AND ended_at IS NULL",
    ).run(running);
  }
  db.close();
  return { landing };
}

async function shoot(page: Page, lang: Lang, name: string) {
  // Nothing moving, no caret blinking, no pointer over anything.
  await page.mouse.move(0, SIZE.height - 1);
  await page.waitForTimeout(400);
  const dir = join(OUT, lang);
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: join(dir, `${name}.png`), animations: "disabled", caret: "hide" });
}

for (const lang of ["en", "fr"] as const) {
  test(`README pictures (${lang})`, async ({ app }) => {
    test.setTimeout(180_000);
    await app.setViewportSize(SIZE);
    const { landing } = await seed(app, lang);
    await app.reload();
    await app.locator("[data-nav=today]").waitFor();

    await app.locator("[data-nav=today]").click();
    await expect(app.locator("[data-session-block]").first()).toBeVisible();
    await shoot(app, lang, "today");

    await app.locator("[data-nav=calendar]").click();
    await app.locator("[data-view=week]").click();
    await shoot(app, lang, "week");

    await app.locator(`[data-drop-place="inbox"]`).click();
    await app.locator("[data-drop-place]").nth(1).click();
    await app.locator(`[data-page-row="${landing.id}"] button`).first().click();
    await expect(app.locator(".prose-vity table")).toBeVisible();
    await shoot(app, lang, "note");

    // An assistant at work: it captures an idea through vity's MCP server.
    const d = DEMO[lang];
    mcp([
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: d.client, version: "1" } } },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "create_note", arguments: { title: d.ask.note, content: d.ask.noteBody, status: "idea" } } },
    ]);
    // With less motion asked for, the example shows played.
    await app.emulateMedia({ reducedMotion: "reduce" });
    await app.locator("[data-nav=mcp]").click();
    await app.locator("[data-mcp-use=plan]").click();
    await shoot(app, lang, "mcp");
    await app.emulateMedia({ reducedMotion: null });

    // A reminder that matters takes the whole screen.
    await invoke(app, "alert_create", { input: { message: d.reminder, fire_at: at(0), recurrence: null, page_id: null, important: true } });
    await expect.poll(async () => (await shownWindows(app, "#alert")).length, { timeout: 15_000 }).toBeGreaterThan(0);
    const [alert] = await shownWindows(app, "#alert");
    await alert.waitForTimeout(800);
    mkdirSync(join(OUT, lang), { recursive: true });
    await alert.screenshot({ path: join(OUT, lang, "alert.png"), animations: "disabled" });
    expect(windows(app, "#alert").length).toBeGreaterThan(0);
  });
}
