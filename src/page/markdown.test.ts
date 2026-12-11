import { expect, test } from "bun:test";
import { toMarkdown } from "./markdown.ts";
import type { TextBlock, TextRole } from "./types.ts";

const box = { x0: 0, y0: 0, x1: 100, y1: 10 };
const text = (role: TextRole, t: string): TextBlock => ({ kind: "text", box, role, lines: [{ segments: [{ kind: "text", text: t, box }] }] });

test("headers and footers are in the Markdown, an unread formula is not", () => {
  const md = toMarkdown([text("furniture", "Annual Report 2024"), text("paragraph", "Body text."), text("unread-formula", "x2+y2"), text("furniture", "Page 3")]);
  expect(md).toContain("Annual Report 2024");
  expect(md).toContain("Page 3");
  expect(md).not.toContain("x2+y2");
});
