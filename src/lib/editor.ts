import { Plugin } from "@tiptap/pm/state";
import { Extension } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Markdown } from "@tiptap/markdown";
import { Placeholder } from "@tiptap/extensions";
import Paragraph from "@tiptap/extension-paragraph";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import Image from "@tiptap/extension-image";
import { renderTableToMarkdown, Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";
import { imageUrl } from "./images";

// Written without the blank lines TipTap puts around it, which would add up at each save.
const NoteTable = Table.extend({
  renderMarkdown: (node, h) => renderTableToMarkdown(node, h).trim(),
}).configure({ renderWrapper: true });

// An image alone on its line stays in its paragraph: images are inline, so one in a
// sentence takes typing around it too.
const NoteParagraph = Paragraph.extend({
  parseMarkdown(token, h) {
    const tokens = token.tokens ?? [];
    if (tokens.length === 1 && tokens[0].type === "image") return h.createNode("paragraph", undefined, h.parseInline(tokens));
    return this.parent!(token, h);
  },
});

/**
 * Text pasted with no HTML beside it (from a text editor, a chat) that holds a Markdown
 * table goes in as Markdown, so the table is a table. Any other text goes in line by line,
 * as typed; a cell takes its text as it always did.
 */
const TablePaste = Extension.create({
  name: "tablePaste",
  addProseMirrorPlugins() {
    const { editor } = this;
    return [
      new Plugin({
        props: {
          handlePaste: (_view, event) => {
            const data = event.clipboardData;
            if (!data || data.types.includes("text/html") || !editor.markdown || editor.isActive("table")) return false;
            const doc = editor.markdown.parse(data.getData("text/plain"));
            if (!doc.content?.some((node) => node.type === "table")) return false;
            return editor.commands.insertContent(doc.content);
          },
        },
      }),
    ];
  },
});

/** An image's width, after its text as Obsidian writes it: `![a cat|320](images/…)`. */
const WIDTH = /^(.*)\|([1-9]\d*)$/s;
/** The narrowest an image is made from its handles. */
const MIN_WIDTH = 80;

/**
 * An image of the note: its Markdown keeps `images/…`, the page shows it from vity's
 * images folder, and a file gone shows as a quiet box naming it. A handle on each side
 * makes it wider or narrower, never past the note's width; with no width given, it
 * shows as it is, as wide as the note at most.
 */
const noteImage = (missing: (src: string) => string) =>
  Image.extend({
    parseMarkdown: (token, h) => {
      const sized = WIDTH.exec(token.text ?? "");
      return h.createNode("image", { src: token.href, title: token.title, alt: sized ? sized[1] : token.text, width: sized ? Number(sized[2]) : null });
    },
    renderMarkdown: (node) => {
      const { src, alt, title, width } = node.attrs ?? {};
      const text = `${alt ?? ""}${width ? `|${width}` : ""}`;
      return title ? `![${text}](${src ?? ""} "${title}")` : `![${text}](${src ?? ""})`;
    },
    addNodeView() {
      return ({ node, view, getPos, editor }) => {
        const dom = document.createElement("span");
        dom.className = "note-image";
        let current = node;
        let src = "";
        let img: HTMLImageElement | null = null;
        const sizeTo = (width: number | null) => img && (img.style.width = width ? `${width}px` : "");

        // Dragged out or in from a handle, the image follows; its width is saved once let go.
        const resize = (e: MouseEvent, sign: 1 | -1) => {
          if (e.button !== 0 || !editor.isEditable || !img) return;
          e.preventDefault();
          const from = e.clientX;
          const start = img.getBoundingClientRect().width;
          const max = view.dom.clientWidth;
          let width: number | null = null;
          const move = (ev: MouseEvent) => {
            width = Math.round(Math.min(max, Math.max(MIN_WIDTH, start + sign * (ev.clientX - from))));
            sizeTo(width);
          };
          const up = () => {
            window.removeEventListener("mousemove", move);
            dom.classList.remove("resizing");
            const pos = getPos();
            if (width !== null && width !== current.attrs.width && typeof pos === "number") {
              view.dispatch(view.state.tr.setNodeAttribute(pos, "width", width));
            }
          };
          dom.classList.add("resizing");
          window.addEventListener("mousemove", move);
          window.addEventListener("mouseup", up, { once: true });
        };
        const handle = (side: "left" | "right") => {
          const el = document.createElement("span");
          el.className = "note-image-handle";
          el.dataset.imageHandle = side;
          el.addEventListener("mousedown", (e) => resize(e, side === "right" ? 1 : -1));
          return el;
        };

        const show = (n: typeof node) => {
          src = n.attrs.src ?? "";
          img = document.createElement("img");
          img.src = imageUrl(src);
          img.alt = n.attrs.alt ?? "";
          if (n.attrs.title) img.title = n.attrs.title;
          img.loading = "lazy";
          img.decoding = "async";
          img.draggable = false;
          img.onerror = () => {
            img = null;
            const box = document.createElement("span");
            box.className = "note-image-missing";
            box.dataset.imageMissing = src;
            box.textContent = missing(src);
            dom.replaceChildren(box);
          };
          sizeTo(n.attrs.width);
          dom.replaceChildren(img, handle("left"), handle("right"));
        };
        show(node);
        return {
          dom,
          update: (next) => {
            if (next.type !== node.type) return false;
            if ((next.attrs.src ?? "") !== src) show(next);
            else sizeTo(next.attrs.width);
            current = next;
            return true;
          },
          // The handles are the image's own: a press on one is no click in the text.
          stopEvent: (e) => e.target instanceof Element && e.target.closest(".note-image-handle") !== null,
        };
      };
    },
  }).configure({ inline: true });

/** What a note's text can hold, and how it reads and writes Markdown. */
export function noteExtensions(placeholder: string, missingImage: (src: string) => string = (src) => src) {
  return [
    StarterKit.configure({ link: { openOnClick: false }, paragraph: false }),
    NoteParagraph,
    TaskList,
    TaskItem.configure({ nested: true }),
    NoteTable,
    TableRow,
    TableHeader,
    TableCell,
    noteImage(missingImage),
    Placeholder.configure({ placeholder }),
    Markdown,
    TablePaste,
  ];
}
