import { describe, expect, test } from "bun:test";
import { tidyIndraMarkdown, toMarkdown } from "./markdown.ts";
import { splitInlineMath } from "./segments.ts";

const box = { x0: 0, y0: 0, x1: 1, y1: 1 };
const kinds = (t: string) => splitInlineMath(t, box).map((s) => `${s.kind}:${s.text}`);

describe("splitInlineMath", () => {
  test("splits inline LaTeX from text", () => {
    expect(kinds("we have $x _ { i } \\leq 1$ for all i")).toEqual(["text:we have", "math:x _ { i } \\leq 1", "text:for all i"]);
  });
  test("keeps prices as text and escapes them in the markdown", () => {
    expect(kinds("tickets cost $5 to $10 each")).toEqual(["text:tickets cost $5 to $10 each"]);
    const lines = [{ segments: splitInlineMath("tickets cost $5 to $10 each", box) }];
    expect(toMarkdown([{ kind: "text", role: "paragraph", box, lines }])).toBe("tickets cost \\$5 to \\$10 each");
  });
  test("still reads a number alone as math", () => {
    expect(kinds("the root is $2$ here")).toEqual(["text:the root is", "math:2", "text:here"]);
  });
});

describe("toMarkdown spacing", () => {
  test("removes spaces a recognizer put inside Chinese text, and keeps Latin and Thai spaces", () => {
    const md = (text: string) => toMarkdown([{ kind: "text", role: "paragraph", box, lines: [{ segments: [{ kind: "text", text, box }] }] }]);
    expect(md("完形填空（共 12 分，每小题 1 分） 赞美 诗集")).toBe("完形填空（共12分，每小题1分）赞美诗集");
    expect(md("page 12 of 30")).toBe("page 12 of 30");
    expect(md("สวัสดี ครับ")).toBe("สวัสดี ครับ");
  });
});

describe("toMarkdown less-than", () => {
  test("writes a literal < in text as an entity, and leaves math alone", () => {
    const lines = [{ segments: [{ kind: "text" as const, text: "costs with 1/3 < c", box }, { kind: "math" as const, text: "x < 1", box }] }];
    expect(toMarkdown([{ kind: "text", role: "paragraph", box, lines }])).toBe("costs with 1/3 &lt; c $x < 1$");
  });
});

describe("tidyIndraMarkdown", () => {
  test("a bare < becomes an entity, table tags stay", () => {
    expect(tidyIndraMarkdown("p <0.05 and List<String>\n<table><tr><td>a</td></tr></table>")).toBe(
      "p &lt;0.05 and List&lt;String>\n<table><tr><td>a</td></tr></table>",
    );
  });
  test("math keeps its < and its spaces", () => {
    expect(tidyIndraMarkdown("if $a < b$ then $$x <  y$$ 共 12")).toBe("if $a < b$ then $$x <  y$$ 共12");
  });
  test("an escaped dollar does not open math", () => {
    expect(tidyIndraMarkdown("\\$5 <x \\$6")).toBe("\\$5 &lt;x \\$6");
  });
});
