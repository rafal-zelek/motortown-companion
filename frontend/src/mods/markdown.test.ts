import assert from "node:assert/strict";
import { test } from "node:test";
import { parseInline, parseMarkdown } from "./markdown.ts";

const text = (value: string) => ({ type: "text", text: value });

test("paragraphs and the three inline styles", () => {
  assert.deepEqual(
    parseMarkdown("One **bold** and *slanted*\nwith `code`.\n\nTwo"),
    [
      {
        type: "p",
        children: [
          text("One "),
          { type: "strong", children: [text("bold")] },
          text(" and "),
          { type: "em", children: [text("slanted")] },
          text(" with "),
          { type: "code", text: "code" },
          text("."),
        ],
      },
      { type: "p", children: [text("Two")] },
    ],
  );
});

test("both kinds of list, also right after a paragraph", () => {
  assert.deepEqual(
    parseMarkdown("Features:\n- one\n- two\n  wrapped\n1. first\n2. second"),
    [
      { type: "p", children: [text("Features:")] },
      { type: "ul", items: [[text("one")], [text("two wrapped")]] },
      { type: "ol", items: [[text("first")], [text("second")]] },
    ],
  );
});

test("everything else stays literal text", () => {
  for (const source of [
    "# Heading",
    "[Install](https://example.com)",
    "![x](https://example.com/x.png)",
    '<img src=x onerror="alert(1)">',
    "| a | b |",
    "2 * 3 * 4",
  ])
    assert.deepEqual(parseMarkdown(source), [
      { type: "p", children: [text(source)] },
    ]);
});

test("unbalanced marks stay as written", () => {
  assert.deepEqual(parseInline("**open and `tick"), [text("**open and `tick")]);
});

test("control and direction-changing characters are removed", () => {
  assert.deepEqual(parseMarkdown("safe\u202Egpj.exe\u0007"), [
    { type: "p", children: [text("safegpj.exe")] },
  ]);
});
