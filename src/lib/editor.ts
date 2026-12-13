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

/**
 * An image of the note: its Markdown keeps `images/…`, the page shows it from vity's
 * images folder, and a file gone shows as a quiet box naming it.
 */
const noteImage = (missing: (src: string) => string) =>
  Image.extend({
    addNodeView() {
      return ({ node }) => {
        const dom = document.createElement("span");
        dom.className = "note-image";
        let src = "";
        const show = (n: typeof node) => {
          src = n.attrs.src ?? "";
          const img = document.createElement("img");
          img.src = imageUrl(src);
          img.alt = n.attrs.alt ?? "";
          if (n.attrs.title) img.title = n.attrs.title;
          img.loading = "lazy";
          img.decoding = "async";
          img.draggable = false;
          img.onerror = () => {
            const box = document.createElement("span");
            box.className = "note-image-missing";
            box.dataset.imageMissing = src;
            box.textContent = missing(src);
            dom.replaceChildren(box);
          };
          dom.replaceChildren(img);
        };
        show(node);
        return {
          dom,
          update: (next) => {
            if (next.type !== node.type) return false;
            if ((next.attrs.src ?? "") !== src) show(next);
            return true;
          },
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
