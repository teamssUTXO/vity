import { useCallback, useEffect, useRef, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Markdown } from "@tiptap/markdown";
import { Placeholder } from "@tiptap/extensions";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import {
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  CircleDashed,
  Ellipsis,
  FolderInput,
  Hash,
  Inbox,
  Trash2,
  X,
} from "lucide-react";
import { DatePicker } from "../components/DatePicker";
import { MarkdownTips } from "../components/MarkdownTips";
import { TaskCheckbox } from "../components/TaskList";
import { IconButton, Menu, statusChipClass } from "../components/ui";
import { useI18n } from "../i18n";
import { useBump, useData } from "../lib/data";
import { notes, STATUSES, type Page, type PagePatch, type Place, type Status } from "../lib/notes";
import { useRoute } from "../lib/route";
import { tasks as tasksApi, type Task, type TaskPatch } from "../lib/tasks";

const SAVE_DELAY = 500;

type SaveState = "idle" | "saving" | "saved" | { error: string };

/** Batches edits and writes them after a short pause; flushes on unmount. */
function useAutosave(id: number) {
  const pending = useRef<PagePatch>({});
  const timer = useRef<number | undefined>(undefined);
  const [state, setState] = useState<SaveState>("idle");

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    const patch = pending.current;
    if (Object.keys(patch).length === 0) return;
    pending.current = {};
    setState("saving");
    try {
      await notes.updatePage(id, patch);
      setState("saved");
    } catch (e) {
      // Put the edit back so the next change retries it.
      pending.current = { ...patch, ...pending.current };
      setState({ error: String(e) });
    }
  }, [id]);

  const save = useCallback(
    (patch: PagePatch) => {
      pending.current = { ...pending.current, ...patch };
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, SAVE_DELAY);
    },
    [flush],
  );

  useEffect(() => {
    const onUnload = () => void flush();
    window.addEventListener("beforeunload", onUnload);
    return () => {
      window.removeEventListener("beforeunload", onUnload);
      void flush();
    };
  }, [flush]);

  return { save, flush, state };
}

function SaveIndicator({ state }: { state: SaveState }) {
  const { t } = useI18n();
  if (state === "idle") return null;
  if (typeof state === "object")
    return <span className="text-xs text-danger">{t("page.saveFailed", { error: state.error })}</span>;
  return (
    <span className="text-xs text-faint" aria-live="polite">
      {state === "saving" ? t("page.saving") : t("page.saved")}
    </span>
  );
}

const ghost =
  "inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px] text-faint transition-colors hover:bg-soft hover:text-muted [&>svg]:size-[14px]";

function TagsInput({ tags, onChange }: { tags: string[]; onChange: (tags: string[]) => void }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState("");
  const add = () => {
    const tag = draft.trim().replace(/^#/, "");
    if (tag && !tags.some((x) => x.toLowerCase() === tag.toLowerCase())) onChange([...tags, tag]);
    setDraft("");
  };
  return (
    <div className="flex flex-wrap items-center gap-1">
      {tags.map((tag) => (
        <span key={tag} className="flex h-7 items-center gap-0.5 rounded-md bg-soft pr-1 pl-2 text-[13px] text-muted">
          #{tag}
          <button
            type="button"
            aria-label={t("page.removeTag", { tag })}
            onClick={() => onChange(tags.filter((x) => x !== tag))}
            className="grid size-4 place-items-center rounded hover:bg-line hover:text-ink"
          >
            <X className="size-3" />
          </button>
        </span>
      ))}
      <label className="flex h-7 items-center gap-1 rounded-md px-2 text-faint focus-within:bg-soft hover:bg-soft">
        <Hash aria-hidden className="size-[13px] shrink-0" />
        <input
          value={draft}
          aria-label={t("page.tags")}
          placeholder={t("page.addTag")}
          onChange={(e) => setDraft(e.target.value.replace(",", ""))}
          onBlur={add}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === ",") {
              e.preventDefault();
              add();
            } else if (e.key === "Backspace" && !draft && tags.length) {
              onChange(tags.slice(0, -1));
            }
          }}
          style={{ width: `${Math.max(draft.length, t("page.addTag").length) + 1}ch` }}
          className="bg-transparent text-[13px] text-ink outline-none placeholder:text-faint focus-visible:outline-none"
        />
      </label>
    </div>
  );
}

type Props = Pick<Page, "status" | "next_step" | "next_step_date" | "tags">;

const statusDot: Record<Status, string> = {
  idea: "bg-info",
  active: "bg-ok",
  paused: "bg-warn",
  done: "bg-faint",
};

function StatusPicker({ status, onChange }: { status: Status | null; onChange: (s: Status | "") => void }) {
  const { t } = useI18n();
  return (
    <Menu
      align="left"
      trigger={(p) =>
        status ? (
          <button
            type="button"
            {...p}
            aria-label={`${t("page.status")}: ${t(`pageStatus.${status}`)}`}
            className={`inline-flex h-7 items-center gap-1 rounded-md pr-1.5 pl-2 text-[13px] font-medium ${statusChipClass(status)}`}
          >
            {t(`pageStatus.${status}`)}
            <ChevronDown aria-hidden className="size-3 opacity-60" />
          </button>
        ) : (
          <button type="button" {...p} className={ghost}>
            <CircleDashed aria-hidden />
            {t("page.addStatus")}
          </button>
        )
      }
      items={[
        ...STATUSES.map((s) => ({
          label: t(`pageStatus.${s}`),
          icon: <span className={`size-2 rounded-full ${statusDot[s]}`} />,
          checked: status === s,
          onSelect: () => onChange(s),
        })),
        ...(status ? [{ label: t("page.noStatus"), icon: <X />, onSelect: () => onChange("") }] : []),
      ]}
    />
  );
}

/**
 * Optional properties of any page, always in one row and in the same order:
 * status, next step (with its date), tags. Empty ones show as faint prompts.
 */
/** When this page is a task's note: its checkbox and day, editable here too. */
function LinkedTask({ pageId }: { pageId: number }) {
  const { t } = useI18n();
  const bump = useBump();
  const [task, setTask] = useState<Task | null>(null);
  useEffect(() => {
    let alive = true;
    tasksApi
      .forPage(pageId)
      .then((x) => alive && setTask(x))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [pageId]);
  if (!task) return null;
  const update = async (patch: TaskPatch) => {
    setTask(await tasksApi.update(task.id, patch));
    bump();
  };
  return (
    <span className="inline-flex h-7 items-center gap-1 rounded-md bg-soft pr-0.5 pl-2 text-[13px]">
      <TaskCheckbox task={task} onToggle={() => update({ done: !task.done })} />
      <span className="pl-1 text-muted">{t("tasks.linked")}</span>
      <DatePicker
        value={task.date}
        clearable={false}
        label={t("tasks.move")}
        onChange={(date) => date && update({ date })}
      />
    </span>
  );
}

function Properties({
  pageId,
  props,
  onChange,
}: {
  pageId: number;
  props: Props;
  onChange: (patch: PagePatch) => void;
}) {
  const { t } = useI18n();
  const [editingStep, setEditingStep] = useState(false);
  const stepRef = useRef<HTMLInputElement>(null);
  const step = props.next_step ?? "";
  const showStep = editingStep || !!step || !!props.next_step_date;
  const placeholder = t("page.nextStepPlaceholder");

  useEffect(() => {
    if (editingStep) stepRef.current?.focus();
  }, [editingStep]);

  return (
    <section aria-label={t("page.properties")} className="-ml-2 flex flex-wrap items-center gap-1">
      <LinkedTask pageId={pageId} />
      <StatusPicker status={props.status} onChange={(status) => onChange({ status })} />
      {showStep ? (
        <span className="inline-flex max-w-full items-center rounded-md">
          <label className="flex h-7 min-w-0 items-center gap-1.5 rounded-md px-2 focus-within:bg-soft hover:bg-soft">
            <ArrowRight aria-hidden className="size-[14px] shrink-0 text-faint" />
            {/* The hidden copy sizes the input to its text, so the row reads like plain words. */}
            <span className="inline-grid max-w-[360px] min-w-0 text-[13px]">
              <span aria-hidden className="invisible col-start-1 row-start-1 truncate whitespace-pre">
                {step || placeholder}
              </span>
              <input
                ref={stepRef}
                size={1}
                value={step}
                onChange={(e) => onChange({ next_step: e.target.value })}
                onBlur={() => setEditingStep(false)}
                placeholder={placeholder}
                aria-label={t("page.nextStep")}
                className="col-start-1 row-start-1 w-full min-w-0 bg-transparent outline-none placeholder:text-faint focus-visible:outline-none"
              />
            </span>
          </label>
          <DatePicker
            value={props.next_step_date}
            label={t("page.date")}
            onChange={(next_step_date) => onChange({ next_step_date })}
          />
        </span>
      ) : (
        <button type="button" className={ghost} onClick={() => setEditingStep(true)}>
          <ArrowRight aria-hidden />
          {t("page.addNextStep")}
        </button>
      )}
      <TagsInput tags={props.tags} onChange={(tags) => onChange({ tags })} />
    </section>
  );
}

function PageEditor({ page }: { page: Page }) {
  const { t } = useI18n();
  const { go, back } = useRoute();
  const bump = useBump();
  const { save, flush, state } = useAutosave(page.id);
  const { data: spaces = [] } = useData(notes.spaces, []);

  const [title, setTitle] = useState(page.title);
  const [props, setProps] = useState<Props>({
    status: page.status,
    next_step: page.next_step,
    next_step_date: page.next_step_date,
    tags: page.tags,
  });
  const [place, setPlace] = useState<Place>(page.space_id ?? "inbox");
  const titleRef = useRef<HTMLTextAreaElement>(null);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ link: { openOnClick: false } }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Placeholder.configure({ placeholder: t("page.bodyPlaceholder") }),
      Markdown,
    ],
    content: page.content,
    contentType: "markdown",
    editorProps: { attributes: { class: "prose-vity", "aria-label": t("page.bodyPlaceholder") } },
    onUpdate: ({ editor }) => save({ content: editor.getMarkdown() }),
  });

  // New pages start in the title; existing ones are left alone.
  useEffect(() => {
    if (!page.title && !page.content) titleRef.current?.focus();
  }, [page.title, page.content]);

  // Grow the title field with its text.
  useEffect(() => {
    const el = titleRef.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${el.scrollHeight}px`;
  }, [title]);

  const placeName = place === "inbox" ? t("nav.inbox") : (spaces.find((s) => s.id === place)?.name ?? "");

  const changeProps = (patch: PagePatch) => {
    // "" clears a field on the backend; locally it means null.
    const local = Object.fromEntries(
      Object.entries(patch).map(([k, v]) => [k, v === "" ? null : v]),
    ) as Partial<Props>;
    setProps((c) => ({ ...c, ...local }));
    save(patch);
  };

  const moveTo = async (target: Place) => {
    await flush();
    await notes.movePage(page.id, target);
    setPlace(target);
    bump();
    go({ view: "page", id: page.id, place: target });
  };

  const placeItems = [
    { label: t("nav.inbox"), icon: <Inbox />, onSelect: () => moveTo("inbox") },
    ...spaces.map((s) => ({ label: s.name, icon: <Hash />, onSelect: () => moveTo(s.id) })),
  ];

  return (
    <div className="flex min-h-full flex-col">
      <div className="chrome sticky top-0 z-10 flex h-12 items-center gap-1 border-b border-transparent bg-white/90 px-4 backdrop-blur">
        <IconButton label={t("page.back")} onClick={back}>
          <ArrowLeft />
        </IconButton>
        <button
          type="button"
          onClick={() => go({ view: "place", place })}
          className="truncate rounded-md px-1.5 py-0.5 text-[13px] text-muted hover:bg-soft hover:text-ink"
        >
          {placeName}
        </button>
        <ChevronRight aria-hidden className="size-3.5 shrink-0 text-faint" />
        <span className="min-w-0 flex-1 truncate px-1 text-[13px]">{title || t("common.untitled")}</span>
        <SaveIndicator state={state} />
        <Menu
          trigger={(p) => (
            <IconButton label={t("page.moveTo")} {...p}>
              <FolderInput />
            </IconButton>
          )}
          items={placeItems}
        />
        <Menu
          trigger={(p) => (
            <IconButton label={t("page.more")} {...p}>
              <Ellipsis />
            </IconButton>
          )}
          items={[
            {
              label: t("page.trash"),
              icon: <Trash2 />,
              danger: true,
              onSelect: async () => {
                await flush();
                await notes.trashPage(page.id);
                bump();
                go({ view: "place", place });
              },
            },
          ]}
        />
      </div>

      <div className="mx-auto flex w-full max-w-[720px] flex-1 flex-col gap-5 px-10 pt-6 pb-24">
        <textarea
          ref={titleRef}
          value={title}
          rows={1}
          placeholder={t("common.untitled")}
          aria-label={t("common.untitled")}
          onChange={(e) => {
            const v = e.target.value.replace(/\n/g, " ");
            setTitle(v);
            save({ title: v });
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || (e.key === "ArrowDown" && !e.shiftKey)) {
              e.preventDefault();
              // Focus synchronously: TipTap's focus() waits for an animation frame,
              // so fast typing right after Enter would still land in the title.
              if (editor) {
                editor.view.focus();
                editor.commands.setTextSelection(1);
              }
            }
          }}
          className="resize-none overflow-hidden bg-transparent font-head text-[30px] leading-tight font-semibold tracking-[-0.02em] outline-none placeholder:text-faint"
        />
        <Properties pageId={page.id} props={props} onChange={changeProps} />
        <EditorContent editor={editor} className="flex-1 cursor-text" onClick={() => editor?.commands.focus()} />
        <MarkdownTips />
      </div>
    </div>
  );
}

export function PageView({ id }: { id: number }) {
  const { t } = useI18n();
  const [page, setPage] = useState<Page | null | undefined>(undefined);

  // Loaded once per id (not on every data bump) so typing is never reset by a refresh.
  useEffect(() => {
    let alive = true;
    setPage(undefined);
    notes
      .page(id)
      .then((p) => alive && setPage(p))
      .catch(() => alive && setPage(null));
    return () => {
      alive = false;
    };
  }, [id]);

  if (page === undefined) return null;
  if (page === null) return <p className="px-10 py-10 text-muted">{t("page.notFound")}</p>;
  return <PageEditor key={page.id} page={page} />;
}
