// @vitest-environment happy-dom
import { Editor, type JSONContent } from "@tiptap/react";
import { afterEach, expect, test } from "vitest";
import { noteExtensions } from "./editor";
import { addLine, editLine, type Axis, type LineEdit } from "./tableEdit";

// What a row's or a column's menu does to a note's table: no app needed.

const TABLE = "| a | b |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |";
let editor: Editor | null = null;
afterEach(() => editor?.destroy());

/** A note holding `md`, shown in the page. */
function open(md = TABLE) {
  editor = new Editor({ element: document.body.appendChild(document.createElement("div")), extensions: noteExtensions(""), content: md, contentType: "markdown" });
  return editor;
}

/** The table's cells as text, and which row is the header. */
function grid(e: Editor) {
  const table = (e.getJSON().content as JSONContent[] | undefined)?.find((n) => n.type === "table");
  if (!table) return null;
  const text = (n: JSONContent): string => n.text ?? (n.content ?? []).map(text).join("");
  return {
    cells: table.content!.map((row) => row.content!.map(text)),
    header: table.content!.map((row) => row.content!.every((c) => c.type === "tableHeader")),
  };
}

/** Changes the line of the cell at `row`, `col` (counted in the page), as its menu does. */
function edit(e: Editor, row: number, col: number, axis: Axis, change: LineEdit) {
  const cell = e.view.dom.querySelectorAll("tr")[row].querySelectorAll<HTMLTableCellElement>("th, td")[col];
  editLine(e.view, cell, axis, change);
}

test("a row comes before or after another, copies it, is cleared or goes", () => {
  const e = open();
  edit(e, 1, 0, "row", "before");
  expect(grid(e)!.cells).toEqual([["a", "b"], ["", ""], ["1", "2"], ["3", "4"]]);
  edit(e, 3, 1, "row", "after");
  expect(grid(e)!.cells).toEqual([["a", "b"], ["", ""], ["1", "2"], ["3", "4"], ["", ""]]);
  edit(e, 2, 0, "row", "duplicate");
  expect(grid(e)!.cells).toEqual([["a", "b"], ["", ""], ["1", "2"], ["1", "2"], ["3", "4"], ["", ""]]);
  edit(e, 2, 0, "row", "clear");
  expect(grid(e)!.cells).toEqual([["a", "b"], ["", ""], ["", ""], ["1", "2"], ["3", "4"], ["", ""]]);
  edit(e, 5, 0, "row", "delete");
  edit(e, 2, 0, "row", "delete");
  edit(e, 1, 0, "row", "delete");
  expect(grid(e)!.cells).toEqual([["a", "b"], ["1", "2"], ["3", "4"]]);
});

test("the first row stays the only header, whatever comes or goes", () => {
  const e = open();
  edit(e, 0, 0, "row", "delete");
  expect(grid(e)).toEqual({ cells: [["1", "2"], ["3", "4"]], header: [true, false] });
  edit(e, 0, 0, "row", "before");
  expect(grid(e)).toEqual({ cells: [["", ""], ["1", "2"], ["3", "4"]], header: [true, false, false] });
  edit(e, 0, 0, "row", "duplicate");
  expect(grid(e)!.header).toEqual([true, false, false, false]);
});

test("a column comes, is copied, cleared or goes; the last one takes the table", () => {
  const e = open();
  edit(e, 1, 0, "col", "after");
  expect(grid(e)!.cells).toEqual([["a", "", "b"], ["1", "", "2"], ["3", "", "4"]]);
  edit(e, 0, 2, "col", "duplicate");
  expect(grid(e)!.cells).toEqual([["a", "", "b", "b"], ["1", "", "2", "2"], ["3", "", "4", "4"]]);
  edit(e, 0, 0, "col", "clear");
  expect(grid(e)!.cells).toEqual([["", "", "b", "b"], ["", "", "2", "2"], ["", "", "4", "4"]]);
  for (let i = 0; i < 3; i++) edit(e, 0, 0, "col", "delete");
  expect(grid(e)!.cells).toEqual([["b"], ["2"], ["4"]]);
  edit(e, 0, 0, "col", "delete");
  expect(grid(e)).toBeNull();
});

test("the bars along a table's edges add a row or a column at its end, the caret in it", () => {
  const e = open();
  addLine(e.view, e.view.dom.querySelector("table")!, "row");
  expect(grid(e)!.cells).toEqual([["a", "b"], ["1", "2"], ["3", "4"], ["", ""]]);
  e.commands.insertContent("x");
  addLine(e.view, e.view.dom.querySelector("table")!, "col");
  e.commands.insertContent("y");
  expect(grid(e)!.cells).toEqual([["a", "b", "y"], ["1", "2", ""], ["3", "4", ""], ["x", "", ""]]);
});
