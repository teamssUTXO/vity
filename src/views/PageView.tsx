import { useCallback, useEffect, useRef, useState } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Markdown } from "@tiptap/markdown";
import { Placeholder } from "@tiptap/extensions";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import { ArrowLeft, ChevronRight, Ellipsis, FileText, FolderInput, Hash, Inbox, Lightbulb, Trash2, X } from "lucide-react";
import { IconButton, Menu, statusChipClass } from "../components/ui";
import { useI18n } from "../i18n";
import { useBump, useData } from "../lib/data";
import { notes, STATUSES, type Page, type PagePatch, type Place, type Status } from "../lib/notes";
import { useRoute } from "../lib/route";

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

function TagsInput({ tags, onChange }: { tags: string[]; onChange: (tags: string[]) => void }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState("");
  const add = () => {
    const tag = draft.trim().replace(/^#/, "");
    if (tag && !tags.some((x) => x.toLowerCase() === tag.toLowerCase())) onChange([...tags, tag]);
    setDraft("");
  };
  return (
    <div className="flex min-h-8 flex-wrap items-center gap-1.5">
      {tags.map((tag) => (
        <span key={tag} className="flex items-center gap-0.5 rounded-md bg-soft-2 py-0.5 pr-0.5 pl-1.5 text-xs text-muted">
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
      <input
        value={draft}
        aria-label={t("page.tags")}
        placeholder={tags.length ? "" : t("page.tagsPlaceholder")}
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
        className="min-w-24 flex-1 bg-transparent py-1 text-[13px] outline-none placeholder:text-faint"
      />
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_minmax(0,1fr)] items-center gap-3 py-1">
      <span className="text-[13px] text-muted">{label}</span>
      {children}
    </div>
  );
}

function CardFields({
  page,
  onChange,
}: {
  page: Pick<Page, "status" | "next_step" | "next_step_date" | "tags">;
  onChange: (patch: Partial<Page>) => void;
}) {
  const { t } = useI18n();
  return (
    <section className="flex flex-col rounded-xl border border-line px-4 py-2">
      <Field label={t("page.status")}>
        <div role="radiogroup" aria-label={t("page.status")} className="flex flex-wrap gap-1">
          {STATUSES.map((s: Status) => {
            const active = page.status === s;
            return (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onChange({ status: s })}
                className={`rounded-full px-2.5 py-0.5 text-xs font-medium transition-colors ${
                  active ? statusChipClass(s) : "text-muted hover:bg-soft hover:text-ink"
                }`}
              >
                {t(`cardStatus.${s}`)}
              </button>
            );
          })}
        </div>
      </Field>
      <Field label={t("page.nextStep")}>
        <div className="flex items-center gap-2">
          <input
            value={page.next_step ?? ""}
            onChange={(e) => onChange({ next_step: e.target.value })}
            placeholder={t("page.nextStepPlaceholder")}
            aria-label={t("page.nextStep")}
            className="h-8 min-w-0 flex-1 rounded-lg bg-soft px-2.5 text-[13px] outline-none placeholder:text-faint focus:bg-soft-2"
          />
          <input
            type="date"
            value={page.next_step_date ?? ""}
            onChange={(e) => onChange({ next_step_date: e.target.value })}
            aria-label={t("page.date")}
            className="h-8 rounded-lg bg-soft px-2 text-[13px] text-muted outline-none focus:bg-soft-2"
          />
        </div>
      </Field>
      <Field label={t("page.tags")}>
        <TagsInput tags={page.tags} onChange={(tags) => onChange({ tags })} />
      </Field>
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
  const [kind, setKind] = useState(page.kind);
  const [card, setCard] = useState({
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

  const changeCard = (patch: Partial<Page>) => {
    setCard((c) => ({ ...c, ...patch }));
    save(patch as PagePatch);
  };

  const toggleKind = async () => {
    const next = kind === "card" ? "note" : "card";
    setKind(next);
    const patch: PagePatch = { kind: next };
    if (next === "card" && !card.status) {
      patch.status = "idea";
      setCard((c) => ({ ...c, status: "idea" }));
    }
    save(patch);
    await flush();
    bump();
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
            kind === "card"
              ? { label: t("page.toNote"), icon: <FileText />, onSelect: toggleKind }
              : { label: t("page.toCard"), icon: <Lightbulb />, onSelect: toggleKind },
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
        {kind === "card" && <CardFields page={card} onChange={changeCard} />}
        <EditorContent editor={editor} className="flex-1 cursor-text" onClick={() => editor?.commands.focus()} />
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
