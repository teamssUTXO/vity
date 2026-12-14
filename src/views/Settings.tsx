import { useEffect, useRef, useState } from "react";
import { ArrowRight, ChevronDown, Download, FolderOpen, Keyboard, RefreshCw, RotateCcw, Upload } from "lucide-react";
import { CopyBlock, useClients } from "../components/Connect";
import { DEFAULT_SHORTCUT, ShortcutField } from "../components/ShortcutField";
import { UpdateDialog, useProgressText } from "../components/Update";
import { Button, ConfirmDialog, Menu, Row, Section, Switch } from "../components/ui";
import { LOCALES, useI18n } from "../i18n";
import type { MessageKey } from "../i18n/en";
import { api, type AppStatus, type HotkeyStatus } from "../lib/api";
import { BAR_POSITIONS, type BarPosition } from "../lib/bar";
import { useBump, useData } from "../lib/data";
import { mcp } from "../lib/mcp";
import { onboarding, type Profile } from "../lib/onboarding";
import { useRoute } from "../lib/route";
import { useAutostart, useBarEnabled, useBarPosition, useCarryOver, useCheckUpdates, usePauseReminder, useTrashDays } from "../lib/settings";
import { checkNow, useUpdates } from "../lib/updates";

type Tab = "general" | "ai";

function LanguageSelect({ labelId }: { labelId: string }) {
  const { locale, setLocale } = useI18n();
  const current = LOCALES.find((l) => l.code === locale);
  return (
    <Menu
      trigger={(p) => (
        <Button {...p} aria-labelledby={labelId} aria-haspopup="menu" className="min-w-[132px] justify-between">
          <span lang={current?.code}>{current?.label}</span>
          <ChevronDown aria-hidden className="size-3.5 text-muted" />
        </Button>
      )}
      items={LOCALES.map((l) => ({
        label: l.label,
        checked: l.code === locale,
        onSelect: () => setLocale(l.code),
      }))}
    />
  );
}

const POSITION_LABEL: Record<BarPosition, MessageKey> = {
  "top-center": "settings.posTopCenter",
  "top-left": "settings.posTopLeft",
  "top-right": "settings.posTopRight",
  "bottom-left": "settings.posBottomLeft",
  "bottom-right": "settings.posBottomRight",
};

const PAUSE_CHOICES = [0, 5, 10, 15, 20, 30];

/** How long on a break before "still on a break?" rings; never, or a few minutes. */
function PauseReminderSelect({ labelId }: { labelId: string }) {
  const { t } = useI18n();
  const [minutes, change] = usePauseReminder();
  const label = (n: number) => (n ? t("settings.minutes", { n }) : t("settings.pauseOff"));
  return (
    <Menu
      trigger={(p) => (
        <Button {...p} aria-labelledby={labelId} aria-haspopup="menu" disabled={minutes === null} className="min-w-[132px] justify-between" data-pause-reminder>
          <span>{minutes === null ? "…" : label(minutes)}</span>
          <ChevronDown aria-hidden className="size-3.5 text-muted" />
        </Button>
      )}
      items={PAUSE_CHOICES.map((n) => ({ label: label(n), checked: minutes === n, onSelect: () => void change(n) }))}
    />
  );
}

const TRASH_CHOICES = [7, 14, 30, 60, 90, 0];

/** How long a note stays in the trash before it is deleted for good; or for ever. */
function TrashDaysSelect({ labelId }: { labelId: string }) {
  const { t } = useI18n();
  const [days, change] = useTrashDays();
  const label = (n: number) => (n ? t("settings.days", { n }) : t("settings.trashNever"));
  return (
    <Menu
      trigger={(p) => (
        <Button {...p} aria-labelledby={labelId} aria-haspopup="menu" disabled={days === null} className="min-w-[132px] justify-between" data-trash-days>
          <span>{days === null ? "…" : label(days)}</span>
          <ChevronDown aria-hidden className="size-3.5 text-muted" />
        </Button>
      )}
      items={TRASH_CHOICES.map((n) => ({ label: label(n), checked: days === n, onSelect: () => void change(n) }))}
    />
  );
}

function PositionSelect({ labelId }: { labelId: string }) {
  const { t } = useI18n();
  const [position, setPosition] = useBarPosition();
  return (
    <Menu
      trigger={(p) => (
        <Button {...p} aria-labelledby={labelId} aria-haspopup="menu" disabled={!position} className="min-w-[132px] justify-between" data-focus-position>
          <span>{position ? t(POSITION_LABEL[position]) : "…"}</span>
          <ChevronDown aria-hidden className="size-3.5 text-muted" />
        </Button>
      )}
      items={BAR_POSITIONS.map((v) => ({
        label: t(POSITION_LABEL[v]),
        checked: v === position,
        onSelect: () => void setPosition(v),
      }))}
    />
  );
}

const FIELD =
  "h-8 w-[136px] rounded-lg border border-line bg-white px-2.5 text-[13px] outline-none placeholder:text-muted focus:border-ink focus-visible:outline-none";

/** First and last name, kept when a field is left. */
function NameFields({ labelId }: { labelId: string }) {
  const { t } = useI18n();
  const bump = useBump();
  const { data: saved } = useData(onboarding.profile, []);
  const [draft, setDraft] = useState<Profile | null>(null);
  useEffect(() => {
    if (saved) setDraft(saved);
  }, [saved]);
  const save = () => {
    if (!draft || !saved || (draft.first_name === saved.first_name && draft.last_name === saved.last_name)) return;
    onboarding.setProfile(draft).then(bump, () => setDraft(saved));
  };
  const field = (key: keyof Profile, placeholder: string) => (
    <input
      value={draft?.[key] ?? ""}
      disabled={!draft}
      maxLength={60}
      placeholder={placeholder}
      aria-label={placeholder}
      aria-describedby={labelId}
      data-profile={key}
      onChange={(e) => draft && setDraft({ ...draft, [key]: e.target.value })}
      onBlur={save}
      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      className={FIELD}
    />
  );
  return (
    <div className="flex gap-2">
      {field("first_name", t("guide.firstName"))}
      {field("last_name", t("guide.lastName"))}
    </div>
  );
}

/** What the help section opens, held by the app. */
type Help = { onRestartGuide: () => void; onShortcuts: () => void };

function General({ status, onRestartGuide, onShortcuts }: { status: AppStatus | null } & Help) {
  const { t, rich, shortcut } = useI18n();
  const [autostart, setAutostart] = useAutostart();
  const [folderError, setFolderError] = useState<string | null>(null);
  const [carryOver, setCarryOver] = useCarryOver();
  const [startPopup, setStartPopup] = useBarEnabled();
  // The one just picked, until the app's status catches up.
  const [picked, setPicked] = useState<HotkeyStatus | null>(null);
  const hotkey = picked ?? status?.hotkey;

  return (
    <div className="flex flex-col gap-8">
      <Section title={t("settings.sectionGeneral")}>
        <Row label={t("settings.name")} hint={t("settings.nameHint")} control={({ labelId }) => <NameFields labelId={labelId} />} />
        <Row
          label={t("settings.language")}
          hint={t("settings.languageHint")}
          control={({ labelId }) => <LanguageSelect labelId={labelId} />}
        />
      </Section>

      <Section title={t("settings.sectionShortcut")}>
        <Row
          label={t("settings.shortcut")}
          hint={
            hotkey && !hotkey.registered ? (
              <span className="text-warn">{t("settings.shortcutConflict")}</span>
            ) : (
              rich("settings.shortcutHint", { key: <kbd>{shortcut(hotkey?.label ?? DEFAULT_SHORTCUT)}</kbd> })
            )
          }
          control={({ labelId }) => <ShortcutField hotkey={hotkey} labelId={labelId} onChange={setPicked} />}
        />
      </Section>

      <Section title={t("settings.sectionPlanning")}>
        <Row
          label={t("settings.carryOver")}
          hint={t("settings.carryOverHint")}
          control={({ labelId, hintId }) => (
            <Switch
              checked={!!carryOver}
              disabled={carryOver === null}
              onChange={setCarryOver}
              aria-labelledby={labelId}
              aria-describedby={hintId}
            />
          )}
        />
      </Section>

      <Section title={t("settings.sectionAlerts")}>
        <Row
          label={t("settings.startPopup")}
          hint={t("settings.startPopupHint")}
          control={({ labelId, hintId }) => (
            <Switch
              checked={!!startPopup}
              disabled={startPopup === null}
              onChange={setStartPopup}
              aria-labelledby={labelId}
              aria-describedby={hintId}
            />
          )}
        />
        <Row
          label={t("settings.focusPosition")}
          hint={t("settings.focusPositionHint")}
          control={({ labelId }) => <PositionSelect labelId={labelId} />}
        />
        <Row
          label={t("settings.pauseReminder")}
          hint={t("settings.pauseReminderHint")}
          control={({ labelId }) => <PauseReminderSelect labelId={labelId} />}
        />
      </Section>

      <Section title={t("settings.sectionStartup")}>
        <Row
          label={t("settings.autostart")}
          hint={status?.dev ? `${t("settings.autostartHint")} ${t("settings.installedOnly")}` : t("settings.autostartHint")}
          control={({ labelId, hintId }) => (
            <Switch
              checked={!!autostart}
              disabled={autostart === null}
              onChange={setAutostart}
              aria-labelledby={labelId}
              aria-describedby={hintId}
            />
          )}
        />
      </Section>

      <Section title={t("settings.sectionHelp")}>
        <Row
          label={t("settings.guide")}
          hint={t("settings.guideHint")}
          control={() => (
            <Button data-guide-restart onClick={onRestartGuide}>
              <RotateCcw aria-hidden className="size-[14px]" />
              {t("settings.guideRestart")}
            </Button>
          )}
        />
        <Row
          label={t("shortcuts.title")}
          hint={t("settings.shortcutsHint")}
          control={() => (
            <Button data-shortcuts-open onClick={onShortcuts}>
              <Keyboard aria-hidden className="size-[14px]" />
              {t("settings.shortcutsOpen")}
            </Button>
          )}
        />
      </Section>

      <Section title={t("settings.sectionData")}>
        <Row
          label={t("settings.trashDays")}
          hint={t("settings.trashDaysHint")}
          control={({ labelId }) => <TrashDaysSelect labelId={labelId} />}
        />
        <Row
          label={t("settings.dataFolder")}
          hint={
            status ? (
              <>
                <span className="font-mono text-xs">{status.db_path}</span>
                {folderError && (
                  <span role="alert" className="block text-warn">
                    {t("settings.openFolderFailed", { error: folderError })}
                  </span>
                )}
              </>
            ) : undefined
          }
          control={() => (
            <Button
              disabled={!status}
              onClick={() => {
                setFolderError(null);
                api.openDataDir().catch((e) => setFolderError(String(e)));
              }}
            >
              <FolderOpen aria-hidden className="size-[14px]" />
              {t("settings.openFolder")}
            </Button>
          )}
        />
        <BackupRow />
      </Section>

      <UpdatesSection status={status} />
    </div>
  );
}

/**
 * The arrows of "Check now": they turn like a loader while it looks, and once it
 * is over they end their turn rather than snap back. With less motion asked for,
 * they stay still (styles.css).
 */
function CheckIcon({ turning }: { turning: boolean }) {
  const [spin, setSpin] = useState(turning);
  if (turning && !spin) setSpin(true);
  return (
    <RefreshCw
      aria-hidden
      onAnimationIteration={() => !turning && setSpin(false)}
      className={`size-[14px] ${spin ? "animate-spin" : ""}`}
    />
  );
}

/** The version running, what a check found, and whether vity looks by itself. */
function UpdatesSection({ status }: { status: AppStatus | null }) {
  const { t } = useI18n();
  const { state } = useUpdates();
  const progressText = useProgressText();
  const [auto, setAuto] = useCheckUpdates();
  const [open, setOpen] = useState(false);
  const said = (() => {
    switch (state.kind) {
      case "upToDate":
        return t("settings.upToDate");
      case "available":
        return t("updates.available", { version: state.version });
      case "installing":
        return progressText(state);
    }
  })();
  const checking = state.kind === "upToDate" && state.checking;
  return (
    <>
      <Section title={t("settings.sectionUpdates")}>
        <Row
          label={status ? `${t("settings.version")} ${status.version}` : t("settings.version")}
          hint={<span data-update-said>{said}</span>}
          control={() =>
            state.kind === "available" ? (
              <Button onClick={() => setOpen(true)}>{t("updates.see")}</Button>
            ) : (
              <Button
                data-update-check
                aria-busy={checking}
                disabled={!status || status.dev || checking || state.kind === "installing"}
                onClick={() => void checkNow()}
              >
                <CheckIcon turning={checking} />
                {t("settings.updatesCheck")}
              </Button>
            )
          }
        />
        <Row
          label={t("settings.updatesAuto")}
          hint={status?.dev ? `${t("settings.updatesAutoHint")} ${t("settings.installedOnly")}` : t("settings.updatesAutoHint")}
          control={({ labelId, hintId }) => (
            <Switch
              checked={!!auto}
              disabled={auto === null}
              onChange={setAuto}
              aria-labelledby={labelId}
              aria-describedby={hintId}
            />
          )}
        />
      </Section>
      {open && <UpdateDialog onClose={() => setOpen(false)} />}
    </>
  );
}

/** How to plug an AI assistant into vity; what it can do is on the MCP page. */
function Assistants() {
  const { t } = useI18n();
  const { go } = useRoute();
  const { data: server } = useData(mcp.status, []);
  const clients = useClients(server);
  return (
    <div className="flex flex-col gap-8">
      <p className="text-muted">{t("settings.aiIntro")}</p>
      <Section title={t("settings.aiConnect")}>
        {clients.map((c) => (
          <div key={c.id} className="flex flex-col gap-2.5 px-4 py-3.5">
            <div className="flex flex-col gap-0.5">
              <span className="font-medium">{c.title}</span>
              <span className="text-[13px] text-muted">{c.hint}</span>
            </div>
            {c.text !== undefined && <CopyBlock text={c.text} label={c.label} />}
          </div>
        ))}
      </Section>
      <Button variant="ghost" className="-ml-3 w-fit" onClick={() => go({ view: "mcp" })}>
        {t("settings.aiSeeMcp")}
        <ArrowRight aria-hidden className="size-[14px]" />
      </Button>
    </div>
  );
}

export function Settings({ status, ...help }: { status: AppStatus | null } & Help) {
  const { t } = useI18n();
  const { route } = useRoute();
  const [tab, setTab] = useState<Tab>((route.view === "settings" && route.tab) || "general");
  const tabs: { id: Tab; label: string }[] = [
    { id: "general", label: t("settings.tabGeneral") },
    { id: "ai", label: t("settings.tabAi") },
  ];

  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-6 px-10 py-10">
      <h1 className="font-head text-[28px] font-semibold tracking-[-0.02em]">{t("settings.title")}</h1>

      <div role="tablist" aria-label={t("settings.title")} className="flex gap-5 border-b border-line">
        {tabs.map((tb) => {
          const active = tab === tb.id;
          return (
            <button
              key={tb.id}
              type="button"
              role="tab"
              id={`settings-tab-${tb.id}`}
              aria-selected={active}
              aria-controls={`settings-panel-${tb.id}`}
              // One stop in the tab order; the arrows move between tabs.
              tabIndex={active ? 0 : -1}
              onClick={() => setTab(tb.id)}
              onKeyDown={(e) => {
                const i = tabs.findIndex((x) => x.id === tb.id);
                const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
                if (to === undefined) return;
                e.preventDefault();
                const next = tabs[(to + tabs.length) % tabs.length];
                setTab(next.id);
                document.getElementById(`settings-tab-${next.id}`)?.focus();
              }}
              className={`-mb-px border-b-2 pb-2.5 text-sm transition-colors ${
                active ? "border-ink font-medium text-ink" : "border-transparent text-muted hover:text-ink"
              }`}
            >
              {tb.label}
            </button>
          );
        })}
      </div>

      <div role="tabpanel" tabIndex={0} id={`settings-panel-${tab}`} aria-labelledby={`settings-tab-${tab}`} className="pt-2 focus-visible:outline-none">
        {tab === "general" ? <General status={status} {...help} /> : <Assistants />}
      </div>
    </div>
  );
}

/**
 * All the data in one JSON file: exported to Downloads, or imported in place of the
 * data there is, once confirmed (the data before is saved in Downloads first).
 */
function BackupRow() {
  const { t } = useI18n();
  const file = useRef<HTMLInputElement>(null);
  const [picked, setPicked] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null);
  const failed = (e: unknown) => setNote({ text: t("common.failed", { error: String(e) }), error: true });

  return (
    <>
      <Row
        label={t("settings.backup")}
        hint={
          <>
            {t("settings.backupHint")}
            {note && (
              <span role={note.error ? "alert" : "status"} data-backup-note className={`block ${note.error ? "text-warn" : ""}`}>
                {note.text}
              </span>
            )}
          </>
        }
        control={() => (
          <div className="flex gap-2">
            <Button
              data-backup-export
              onClick={() => {
                setNote(null);
                api.exportData().then((path) => setNote({ text: t("settings.exported", { path }) }), failed);
              }}
            >
              <Download aria-hidden className="size-[14px]" />
              {t("settings.export")}
            </Button>
            <Button data-backup-import onClick={() => file.current?.click()}>
              <Upload aria-hidden className="size-[14px]" />
              {t("settings.import")}
            </Button>
            <input
              ref={file}
              type="file"
              accept=".zip,.json,application/zip,application/json"
              hidden
              data-backup-file
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                setNote(null);
                setPicked({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
              }}
            />
          </div>
        )}
      />
      {picked && (
        <ConfirmDialog
          title={t("settings.importTitle")}
          body={t("settings.importBody", { file: picked.name })}
          confirmLabel={t("settings.importConfirm")}
          onClose={() => setPicked(null)}
          onConfirm={() => {
            // Everything changed: start again from the data now there.
            api.importData(picked.bytes).then(() => window.location.reload(), failed);
          }}
        />
      )}
    </>
  );
}
