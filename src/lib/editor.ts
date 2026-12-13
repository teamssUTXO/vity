import StarterKit from "@tiptap/starter-kit";
import { Markdown } from "@tiptap/markdown";
import { Placeholder } from "@tiptap/extensions";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import { renderTableToMarkdown, Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table";

// Written without the blank lines TipTap puts around it, which would add up at each save.
const NoteTable = Table.extend({
  renderMarkdown: (node, h) => renderTableToMarkdown(node, h).trim(),
}).configure({ renderWrapper: true });

/** What a note's text can hold, and how it reads and writes Markdown. */
export function noteExtensions(placeholder: string) {
  return [
    StarterKit.configure({ link: { openOnClick: false } }),
    TaskList,
    TaskItem.configure({ nested: true }),
    NoteTable,
    TableRow,
    TableHeader,
    TableCell,
    Placeholder.configure({ placeholder }),
    Markdown,
  ];
}
