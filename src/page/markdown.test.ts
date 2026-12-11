import { expect, test } from "bun:test";
import { isolateTableDollars, toMarkdown } from "./markdown.ts";
import type { TextBlock, TextRole } from "./types.ts";

const box = { x0: 0, y0: 0, x1: 100, y1: 10 };
const text = (role: TextRole, t: string): TextBlock => ({ kind: "text", box, role, lines: [{ segments: [{ kind: "text", text: t, box }] }] });

test("headers and footers are in the Markdown, an unread formula is not", () => {
  const md = toMarkdown([text("furniture", "Annual Report 2024"), text("paragraph", "Body text."), text("unread-formula", "x2+y2"), text("furniture", "Page 3")]);
  expect(md).toContain("Annual Report 2024");
  expect(md).toContain("Page 3");
  expect(md).not.toContain("x2+y2");
});

const table = (cells: string) => `<table><tr>${cells}</tr></table>`;

test("a table with an odd number of dollar signs loses the last one, so the prose after it stays prose", () => {
  const md = `${table("<td>$ 1,865</td><td>$ 1,828</td><td>$ 44</td>")}\n\nSales rose to \\$5 million.`;
  expect(isolateTableDollars(md)).toBe(`${table("<td>$ 1,865</td><td>$ 1,828</td><td> 44</td>")}\n\nSales rose to \\$5 million.`);
});

test("a table after an odd number of dollar signs loses all of its own", () => {
  const md = `Prices rose \\$63 per ton.\n\n${table("<td>($)</td><td>$ 2</td>")}\n\nThey fell \\$5 later.`;
  expect(isolateTableDollars(md)).toBe(`Prices rose \\$63 per ton.\n\n${table("<td>()</td><td> 2</td>")}\n\nThey fell \\$5 later.`);
});

test("paired dollar signs in a table stay", () => {
  const md = `Text $x$.\n\n${table("<td>$a$</td><td>$ 5</td><td>$ 6</td>")}`;
  expect(isolateTableDollars(md)).toBe(md);
});
