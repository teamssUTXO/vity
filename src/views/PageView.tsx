import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { ArrowLeft, ChevronDown, ChevronRight, CircleDashed, Ellipsis, FileX2, FolderInput, Hash, Inbox, Pin, Trash2, X } from "lucide-react";
import { EditorMenu, editorMenuAt } from "../components/EditorMenu";
import { MarkdownTips } from "../components/MarkdownTips";
import { NoteSessions } from "../components/NoteSessions";
import { SpaceIcon } from "../components/SpaceLook";
import { TableHandles } from "../components/TableHandles";
import { Button, IconButton, Menu, STATUS_LOOK, StatusMark } from "../components/ui";
import { useI18n } from "../i18n";
import { useBump, useData, useRev } from "../lib/data";
import { noteExtensions } from "../lib/editor";
import { ImageDrop, imageFiles, insertImages } from "../lib/images";
import { rebase } from "../lib/merge";
import { toast } from "../lib/toast";
import { notes, STATUSES, type Page, type PagePatch, type Place, type Status } from "../lib/notes";
import { useRoute } from "../lib/route";
import type { NoteRef } from "../components/sessionDraft";

const SAVE_DELAY = 500;

type SaveState = "idle" | "saving" | "saved" | { error: string };

/** Batches edits and writes them after a short pause; flushes on unmount. */
/** The note's text as last read from or saved to the database, and its hash. */
type Base = { hash: string; content: string };

/**
 * Saves edits a moment after the last one. A save of the text carries the hash
 * of the text it replaces; when the note changed since (an assistant over MCP),
 * it is refused and `onConflict` brings the two together.
 */
function useAutosave(id: number, base: RefObject<Base>, onConflict: RefObject<() => void>) {
  const pending = useRef<PagePatch>({});
  const timer = useRef<number | undefined>(undefined);
  const [state, setState] = useState<SaveState>("idle");

  const flush = useCallback(async () => {
    window.clearTimeout(timer.current);
    const patch = pending.current;
    if (Object.keys(patch).length === 0) return;
    pending.current = {};
    setState("saving");
    const text = patch.content;
    try {
      const saved = await notes.updatePage(id, text === undefined ? patch : { ...patch, base: base.current.hash });
      // The next save of the text starts from this one. A save of the title alone
      // leaves it: a text changed elsewhere since must still be caught.
      if (text !== undefined) base.current = { hash: saved.hash, content: saved.content };
      setState("saved");
    } catch (e) {
      if (text !== undefined && String(e).includes("CONFLICT")) {
        const { content: _, ...rest } = patch;
        pending.current = { ...rest, ...pending.current };
        setState("idle");
        onConflict.current();
        return;
      }
      // Put the edit back so the next change retries it.
      pending.current = { ...patch, ...pending.current };
      setState({ error: String(e) });
    }
  }, [id, base, onConflict]);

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
    <span className="text-xs text-muted" aria-live="polite">
      {state === "saving" ? t("page.saving") : t("page.saved")}
    </span>
  );
}

const ghost =
  "inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px] text-muted transition-colors hover:bg-soft hover:text-ink [&>svg]:size-[14px]";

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
      <label className="flex h-7 items-center gap-1 rounded-md px-2 text-muted focus-within:bg-soft hover:bg-soft">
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
          className="bg-transparent text-[13px] text-ink outline-none placeholder:text-muted focus-visible:outline-none"
        />
      </label>
    </div>
  );
}

type Props = Pick<Page, "status" | "tags">;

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
            data-page-status={status}
            aria-label={t("common.labelled", { label: t("page.status"), value: t(`pageStatus.${status}`) })}
            className="inline-flex h-7 items-center gap-1 rounded-md border border-line pr-1.5 pl-2 transition-colors hover:bg-soft"
          >
            <StatusMark status={status} className="text-[13px] text-ink" />
            <ChevronDown aria-hidden className="size-3 text-muted" />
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
          icon: (() => {
            const { icon: Icon, className } = STATUS_LOOK[s];
            return <Icon className={className} strokeWidth={2.2} />;
          })(),
          checked: status === s,
          onSelect: () => onChange(s),
        })),
        ...(status ? [{ label: t("page.noStatus"), icon: <X />, onSelect: () => onChange("") }] : []),
      ]}
    />
  );
}

/**
 * Optional properties of any page, in one row under its title (the line between
 * it and the writing) and always in the same order: status, tags, then its
 * sessions. Empty ones show as faint prompts.
 */
function Properties({
  page,
  props,
  onChange,
  inert,
}: {
  page: NoteRef;
  props: Props;
  onChange: (patch: PagePatch) => void;
  inert?: boolean;
}) {
  const { t } = useI18n();
  return (
    <section aria-label={t("page.properties")} inert={inert} className="-mt-2 -ml-2 flex flex-wrap items-center gap-1 border-b border-line pb-3">
      <StatusPicker status={props.status} onChange={(status) => onChange({ status })} />
      <TagsInput tags={props.tags} onChange={(tags) => onChange({ tags })} />
      <NoteSessions note={page} />
    </section>
  );
}

function PageEditor({ page }: { page: Page }) {
  const { t } = useI18n();
  const { go, back } = useRoute();
  const bump = useBump();
  const base = useRef<Base>({ hash: page.hash, content: page.content });
  const sync = useRef<() => void>(() => {});
  const { save, flush, state } = useAutosave(page.id, base, sync);
  const { data: spaces = [] } = useData(notes.spaces, []);
  // From the sidebar's list, so unpinning it there shows here too.
  const { data: pinnedList } = useData(() => notes.pages("pinned"), []);
  const pinned = pinnedList ? pinnedList.some((p) => p.id === page.id) : page.pinned;

  const [title, setTitle] = useState(page.title);
  const [props, setProps] = useState<Props>({
    status: page.status,
    tags: page.tags,
  });
  const [place, setPlace] = useState<Place>(page.space_id ?? "inbox");
  // Opened from a session while in the trash: read only until restored.
  const [trashed, setTrashed] = useState(page.trashed);
  const titleRef = useRef<HTMLTextAreaElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const imageInput = useRef<HTMLInputElement>(null);
  const imageFailed = (e: unknown) => toast(t("page.imageFailed", { error: String(e) }));
  // The right click menu, where it was opened.
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const closeMenu = useCallback(() => setMenuAt(null), []);

  const editor = useEditor({
    extensions: [
      ...noteExtensions(t("page.bodyPlaceholder"), (src) => t("page.imageMissing", { src })),
      ImageDrop.configure({ failed: imageFailed }),
    ],
    content: page.content,
    contentType: "markdown",
    editable: !page.trashed,
    editorProps: { attributes: { class: "prose-vity", "aria-label": t("page.bodyPlaceholder") } },
    onUpdate: ({ editor }) => save({ content: editor.getMarkdown() }),
  });

  // Changed outside (an assistant over MCP) while open: its text is read again and
  // what was typed meanwhile is put back on top, instead of being saved over it.
  const rev = useRev();
  const syncing = useRef(false);
  sync.current = async () => {
    if (!editor || trashed || syncing.current) return;
    syncing.current = true;
    try {
      await flush();
      const fresh = await notes.page(page.id);
      if (fresh.hash === base.current.hash) return;
      // Compared as the editor writes Markdown, which may space it its own way.
      const shape = (md: string) => (editor.markdown ? editor.markdown.serialize(editor.markdown.parse(md)) : md);
      const mine = editor.getMarkdown();
      const theirs = shape(fresh.content);
      const merged = rebase(shape(base.current.content), mine, theirs);
      base.current = { hash: fresh.hash, content: fresh.content };
      if (merged.text !== mine) editor.commands.setContent(merged.text, { contentType: "markdown", emitUpdate: false });
      if (merged.text !== theirs) save({ content: merged.text });
      if (!merged.clean) toast(t("page.mergedAtEnd"));
    } catch {
      // Gone meanwhile, or unreadable: left as shown.
    } finally {
      syncing.current = false;
    }
  };
  useEffect(() => {
    void sync.current();
  }, [rev]);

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
    ...spaces.map((s) => ({ label: s.name, icon: <SpaceIcon space={s} />, onSelect: () => moveTo(s.id) })),
  ];

  const restore = async () => {
    await notes.restorePage(page.id);
    setTrashed(false);
    editor?.setEditable(true);
    bump();
  };

  return (
    <div className="flex min-h-full flex-col">
      <nav aria-label={t("page.path")} className="chrome sticky top-0 z-10 flex h-12 items-center gap-1 border-b border-transparent bg-white/90 px-4 backdrop-blur">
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
        <ChevronRight aria-hidden className="size-3.5 shrink-0 text-muted" />
        <span aria-current="page" className="min-w-0 flex-1 truncate px-1 text-[13px]">{title || t("common.untitled")}</span>
        <SaveIndicator state={state} />
        {!trashed && (
          <>
            <IconButton
              label={pinned ? t("page.unpin") : t("page.pin")}
              aria-pressed={pinned}
              data-pin
              className={pinned ? "text-ink" : ""}
              onClick={async () => {
                await notes.pinPage(page.id, !pinned);
                bump();
              }}
            >
              <Pin className={pinned ? "fill-current" : ""} />
            </IconButton>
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
          </>
        )}
      </nav>

      <div className="mx-auto flex w-full max-w-[720px] flex-1 flex-col gap-5 px-10 pt-6 pb-24">
        {trashed && (
          <div role="status" data-page-trashed className="flex items-center gap-2 rounded-lg border border-danger/30 bg-danger-bg py-2 pr-2 pl-3 text-[13px] text-danger">
            <Trash2 aria-hidden className="size-4 shrink-0" />
            <span className="flex-1">{t("page.trashedNotice")}</span>
            <Button data-page-restore onClick={restore}>
              {t("common.restore")}
            </Button>
          </div>
        )}
        <textarea
          ref={titleRef}
          data-page-title
          value={title}
          rows={1}
          placeholder={t("common.untitled")}
          aria-label={t("page.titleLabel")}
          readOnly={trashed}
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
          className="resize-none overflow-hidden bg-transparent font-head text-[30px] leading-tight font-semibold tracking-[-0.02em] outline-none placeholder:text-muted"
        />
        {/* Status, tags and sessions: the line between the title and the writing. */}
        <Properties
          inert={trashed}
          page={{ id: page.id, title, space_id: place === "inbox" ? null : place }}
          props={props}
          onChange={changeProps}
        />
        <div ref={bodyRef} className="relative flex flex-1 flex-col">
          <EditorContent
            editor={editor}
            className="flex-1 cursor-text"
            onClick={() => editor?.commands.focus()}
            onContextMenu={(e) => {
              const at = editor && editorMenuAt(editor, e.nativeEvent);
              if (!at) return;
              e.preventDefault();
              setMenuAt(at);
            }}
          />
          {editor && menuAt && (
            <EditorMenu editor={editor} at={menuAt} onClose={closeMenu} pickImage={() => imageInput.current?.click()} />
          )}
          {editor && <TableHandles editor={editor} box={bodyRef} />}
          <input
            ref={imageInput}
            type="file"
            accept="image/*"
            multiple
            hidden
            data-image-file
            onChange={(e) => {
              const files = imageFiles(e.target.files);
              e.target.value = "";
              if (editor && files.length) insertImages(editor, files, editor.state.selection.from, imageFailed);
            }}
          />
        </div>
        <MarkdownTips />
      </div>
    </div>
  );
}

/** A note opened after it was deleted (from a link, a reminder): say so, and offer a way back. */
function PageGone() {
  const { t } = useI18n();
  const { back } = useRoute();
  return (
    <div className="mx-auto flex max-w-[420px] flex-col items-center gap-3 px-10 py-24 text-center">
      <FileX2 aria-hidden className="size-8 text-muted" strokeWidth={1.5} />
      <p className="font-medium">{t("page.notFound")}</p>
      <Button onClick={back}>
        <ArrowLeft aria-hidden className="size-[14px]" />
        {t("page.back")}
      </Button>
    </div>
  );
}

export function PageView({ id }: { id: number }) {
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
  if (page === null) return <PageGone />;
  return <PageEditor key={page.id} page={page} />;
}
