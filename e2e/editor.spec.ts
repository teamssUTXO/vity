import { expect, test } from "@playwright/test";
import { Editor } from "@tiptap/react";
import { noteExtensions } from "../src/lib/editor";

// A note's Markdown as the editor writes it back at the next keystroke: no app needed.

/** Opens `md` as a note does, types "x" at the end of its last line, and gives the text saved. */
function typed(md: string) {
  const editor = new Editor({ element: null, extensions: noteExtensions(""), content: md, contentType: "markdown" });
  editor.chain().setTextSelection(editor.state.doc.content.size - 1).insertContent({ type: "text", text: "x" }).run();
  const out = editor.getMarkdown();
  editor.destroy();
  return out;
}

// What the editor already writes: kept as it is.
const kept: [string, string, string][] = [
  ["headings", "# One\n\n## Two\n\n### Three\n\nend", "# One\n\n## Two\n\n### Three\n\nendx"],
  ["marks", "Some **bold**, *italic*, _under_, `code` and ~~strike~~ here.\n\nend", "Some **bold**, *italic*, *under*, `code` and ~~strike~~ here.\n\nendx"],
  ["heading with marks", "## A *mixed* `heading`", "## A *mixed* `headingx`"],
  ["code with a backtick", "Use ``a`b`` here", "Use ``a`b`` herex"],
  ["escapes", "\\*not italic\\* and 2 \\* 3 and a_b_c and 1\\. not a list", "\\*not italic\\* and 2 \\* 3 and a\\_b\\_c and 1. not a listx"],
  [
    "links",
    "A [link](https://example.com) and <https://auto.link> and https://bare.link here.\n\nend",
    "A [link](https://example.com) and [https://auto.link](https://auto.link) and [https://bare.link](https://bare.link) here.\n\nendx",
  ],
  ["link with a title", "[site](https://example.com \"Title\") and [**bold link**](https://x.y)", "[site](https://example.com \"Title\") and [**bold linkx**](https://x.y)"],
  ["bullets", "- one\n- two\n  - nested\n  - nested 2\n- three\n\nend", "- one\n- two\n  - nested\n  - nested 2\n- three\n\nendx"],
  ["star bullets", "* one\n* two\n\nend", "- one\n- two\n\nendx"],
  ["loose list", "- one\n\n- two\n\n- three", "- one\n- two\n- threex"],
  ["ordered", "1. one\n2. two\n   1. nested\n3. three\n\nend", "1. one\n2. two\n   1. nested\n3. three\n\nendx"],
  ["ordered from 3", "3. three\n4. four", "3. three\n4. fourx"],
  ["tasks", "- [ ] todo\n- [x] done\n  - [ ] nested\n\nend", "- [ ] todo\n- [x] done\n  - [ ] nested\n\nendx"],
  ["tasks in a numbered list", "1. step\n   - [ ] sub task\n   - [x] done sub\n2. next", "1. step\n   - [ ] sub task\n     - [x] done sub\n2. nextx"],
  ["quote", "> quoted\n> line two\n\nend", "> quoted\n> line two\n\nendx"],
  ["quote with a list and a quote", "> - a\n> - b\n>\n> > deeper", "> - a\n> - b\n>\n> > deeperx"],
  ["code block", "```js\nconst a = 1;\n\nconst b = 2;\n```\n\nend", "```js\nconst a = 1;\n\nconst b = 2;\n```\n\nendx"],
  ["indented code", "    indented code", "```\nindented codex\n```"],
  ["rule", "above\n\n---\n\nbelow\n\nend", "above\n\n---\n\nbelow\n\nendx"],
  ["blank lines", "para one\nsoft line\n\n\n\npara two\n\nend", "para one\nsoft line\n\n\n\npara two\n\nendx"],
  ["line breaks", "line one  \nline two\\\nline three", "line one  \nline two  \nline threex"],
  ["footnote", "A claim[^1].\n\n[^1]: The source.\n\nend", "A claim\\[^1\\].\n\n\\[^1\\]: The source.\n\nendx"],
  ["html", "<b>raw</b> html\n\nend", "&lt;b&gt;raw&lt;/b&gt; html\n\nendx"],
];

for (const [name, md, out] of kept) {
  test(`the editor keeps ${name} as it writes it today`, () => {
    expect(typed(md)).toBe(out);
  });
}

test("a table is kept as it is written", () => {
  const md = [
    "Before",
    "",
    "| Name        | Qty | Note             |",
    "| ----------- | --- | ---------------- |",
    "| **Eggs**    | 12  | `a \\| b`         |",
    "| [Milk](m.x) |     | fresh, *organic* |",
    "",
    "end",
  ].join("\n");
  expect(typed(md)).toBe(`${md}x`);
});

test("a table written by hand keeps its cells and their alignment", () => {
  const md = "| a | b | c |\n|:--|:-:|--:|\n| 1 | 2 | 3 |\n\nend";
  expect(typed(md)).toBe("| a   | b   | c   |\n| :--- | :---: | ---: |\n| 1   | 2   | 3   |\n\nendx");
});

const CAT = `images/${"c".repeat(64)}.webp`;
const DOG = `images/${"d".repeat(64)}.png`;

test("an image is kept as it is written, on its own line or in a sentence", () => {
  const md = `Before\n\n![a cat](${CAT})\n\n![](${DOG} "Rex") and ![a cat](${CAT}) side by side\n\nend`;
  expect(typed(md)).toBe(`${md}x`);
});

test("a line holding an image takes typing", () => {
  expect(typed(`Look ![a cat](${CAT}) here`)).toBe(`Look ![a cat](${CAT}) herex`);
  expect(typed(`![a cat](${CAT})`)).toBe(`![a cat](${CAT})x`);
});

test("an image's width is kept as Obsidian writes it, after its text, and read as its width", () => {
  expect(typed("![a|320](images/x.webp)")).toBe("![a|320](images/x.webp)x");
  expect(typed(`Look ![|80](${DOG} "Rex") here`)).toBe(`Look ![|80](${DOG} "Rex") herex`);
  // In a table, its bar is escaped, as any bar in a cell.
  expect(typed(String.raw`| Photo |
| --- |
| ![a\|320](images/x.webp) |`)).toBe(String.raw`| Photo                     |
| ------------------------- |
| ![a\|320](images/x.webp)x |`);
  const editor = new Editor({ element: null, extensions: noteExtensions(""), content: "![a|320](images/x.webp) ![b](images/y.webp)", contentType: "markdown" });
  const images: Record<string, unknown>[] = [];
  editor.state.doc.descendants((node) => void (node.type.name === "image" && images.push(node.attrs)));
  editor.destroy();
  expect(images).toEqual([
    expect.objectContaining({ src: "images/x.webp", alt: "a", width: 320 }),
    expect.objectContaining({ src: "images/y.webp", alt: "b", width: null }),
  ]);
});
