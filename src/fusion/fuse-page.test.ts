import { describe, expect, test } from "bun:test";
import { toMarkdown } from "../page/markdown.ts";
import type { Block, Line } from "../page/types.ts";
import type { Rect } from "./geometry.ts";
import { fusePage } from "./fuse-page.ts";

const r = (x0: number, y0: number, x1: number, y1: number): Rect => ({ x0, y0, x1, y1 });
const line = (text: string, box: Rect): Line => ({ segments: [{ kind: "text", text, box }] });
const para = (box: Rect, lines: Line[]): Block => ({ kind: "text", role: "paragraph", box, lines });

describe("fusePage", () => {
  test("fixes Paddle's word breaks when Indra reads the same characters", () => {
    const box = r(10, 10, 300, 30);
    const blocks = fusePage({
      blocks: [para(r(0, 0, 400, 40), [line("a w ebapp m anner", box)])],
      rotated: false,
      paddleConfidence: new Map(),
      indra: [{ rect: box, text: "a webapp manner", conf: 1 }],
    });
    expect(toMarkdown(blocks)).toBe("a webapp manner");
  });

  test("a line Paddle read below the confidence floor takes Indra's reading", () => {
    const box = r(10, 10, 300, 30);
    const unsure = line("coetboisãa cconémicaniçnte", box);
    const sure = line("Ministerio del Ambiente", r(10, 40, 300, 60));
    const blocks = fusePage({
      blocks: [para(r(0, 0, 400, 70), [unsure, sure])],
      rotated: false,
      paddleConfidence: new Map([[unsure.segments[0]!, 0.6], [sure.segments[0]!, 0.95]]),
      indra: [{ rect: box, text: "contribuirán económicamente", conf: 0.8 }, { rect: r(10, 40, 300, 60), text: "Ministerio dd Ambiente", conf: 0.8 }],
    });
    expect(toMarkdown(blocks)).toBe("contribuirán económicamente Ministerio del Ambiente");
  });

  test("leaves a rotated page to Paddle", () => {
    const box = r(10, 10, 300, 30);
    const blocks = fusePage({
      blocks: [para(r(0, 0, 400, 40), [line("Dialogue1", box)])],
      rotated: true,
      paddleConfidence: new Map(),
      indra: [{ rect: box, text: "Dialogue 1", conf: 1 }],
    });
    expect(toMarkdown(blocks)).toBe("Dialogue1");
  });

  test("takes Indra's inline math on a page with formulas, but not a reading with an unpaired $", () => {
    const formulas: Block[] = [
      { kind: "formula", box: r(0, 0, 10, 10), latex: "x^2" },
      { kind: "formula", box: r(0, 20, 10, 30), latex: "y^2" },
    ];
    const first = r(0, 40, 400, 60), second = r(0, 70, 400, 90);
    const blocks = fusePage({
      blocks: [...formulas, para(r(0, 40, 400, 90), [line("then x2+1 is odd", first), line("so pi(x) holds", second)])],
      rotated: false,
      paddleConfidence: new Map(),
      indra: [{ rect: first, text: "then $x^2+1$ is odd", conf: 1 }, { rect: second, text: "so \\pi(x)$ holds", conf: 1 }],
    });
    expect(toMarkdown(blocks.slice(2))).toBe("then $x^2+1$ is odd so pi(x) holds");
  });

  test("counts Indra's inline math toward a math page when Paddle read no formulas", () => {
    const first = r(0, 0, 400, 20), second = r(0, 30, 400, 50);
    const blocks = fusePage({
      blocks: [para(r(0, 0, 400, 50), [line("let x2 be even", first), line("and y2 odd", second)])],
      rotated: false,
      paddleConfidence: new Map(),
      indra: [{ rect: first, text: "let $x^2$ be even", conf: 1 }, { rect: second, text: "and $y^2$ odd", conf: 1 }],
    });
    expect(toMarkdown(blocks)).toBe("let $x^2$ be even and $y^2$ odd");
  });

  test("marks variables on a page with formulas, and keeps figure and unread formula text out", () => {
    const blocks = fusePage({
      blocks: [
        { kind: "formula", box: r(0, 0, 10, 10), latex: "x^2" },
        { kind: "formula", box: r(0, 20, 10, 30), latex: "y^2" },
        para(r(0, 40, 400, 60), [line("use induction on k.", r(0, 40, 400, 60))]),
        { kind: "figure", box: r(0, 70, 50, 90), lines: [line("0.5 1.0 1.5", r(0, 70, 50, 90))], textIsContent: false },
        { kind: "text", role: "unread-formula", box: r(0, 100, 50, 120), lines: [line("E(ξτ−k(u)", r(0, 100, 50, 120))] },
      ],
      rotated: false,
      paddleConfidence: new Map(),
      indra: [],
    });
    expect(toMarkdown(blocks)).toBe("$$\nx^2\n$$\n\n$$\ny^2\n$$\n\nuse induction on $k$.");
  });

  test("counts display formulas the layout found but no reader decoded toward a formula page", () => {
    const unread = (y: number): Block => ({ kind: "text", role: "unread-formula", box: r(0, y, 50, y + 10), lines: [line("x2", r(0, y, 50, y + 10))] });
    const blocks = fusePage({ blocks: [unread(0), unread(20), para(r(0, 40, 400, 60), [line("use induction on k.", r(0, 40, 400, 60))])], rotated: false, indra: [], paddleConfidence: new Map() });
    expect(toMarkdown(blocks)).toBe("use induction on $k$.");
  });
});
