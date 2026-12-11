// Writes blocks as Markdown. Tables are HTML because Markdown tables cannot
// hold merged cells; inline math is `$...$` and display math `$$...$$`.

import { repairMarkdownText } from "./text-repairs.ts";
import type { Block, Line, TextRole } from "./types.ts";

const MARKDOWN_SPECIAL = /[\\`*_$]/g;
/**
 * A literal "<" in text is written as an HTML entity, not as "\<": readers that
 * strip HTML tags (the Benchmars scorer among them) take "\<" as the start of a
 * tag and drop the text up to the next ">".
 */
const LESS_THAN = /</g;
const LINE_START = /^(#{1,6}\s|>)/;
const BULLET = /^[•●▪◦]\s*/;
const LIST_ITEM = /^(?:- |\d{1,3}[.)] )/;
const BACKTICKS = /`+/g;
/** A segment that starts with closing punctuation, or with a hyphen and a word, attaches to the one before it: "$k$." not "$k$ .", "$y$-coordinate". */
const CLOSING_PUNCTUATION = /^(?:[.,;:!?)\]]|-\p{L})/u;
const WRAPPED_WORD = /\p{L}-$/u;
const LOWERCASE_START = /^\p{Ll}/u;
const UNSPACED_END = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]$/u;
const UNSPACED_START = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
/**
 * A space that a recognizer put between two Chinese or Japanese characters or
 * full-width punctuation marks, or between one of them and a digit
 * ("共 12 分"). Thai is left out because it puts spaces between phrases.
 */
const CJK = "\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\u3000-\\u303f\\uff00-\\uffef";
const UNSPACED_GAP = new RegExp(`([${CJK}])\\s+(?=[${CJK}\\p{Nd}])|(\\p{Nd})\\s+(?=[${CJK}])`, "gu");

/**
 * In Markdown an engine wrote itself (Indra's), the parts the text rules must
 * not touch: math, `$$...$$` or an unescaped `$...$`, kept by the capture group
 * of the split.
 */
const ENGINE_MATH = /(\$\$[\s\S]*?\$\$|(?<!\\)\$[^$\n]*?(?<!\\)\$)/;
/** A "<" that does not open or close one of the HTML table tags Indra writes. */
const BARE_LESS_THAN = /<(?!\/?(?:table|thead|tbody|tr|td|th)\b)/g;

const TABLE_HTML = /<table[\s\S]*?<\/table>/g;
const DOLLAR = /\$/g;
const dollarsIn = (text: string) => text.match(DOLLAR)?.length ?? 0;

/**
 * Keeps a table's dollar signs from pairing with dollar signs outside it. A
 * reader that takes `$...$` as math pairs the signs across the whole page and
 * does not honour `\$` (the Benchmars scorer is one): a price column with an
 * odd number of signs turns the prose after the table into math, up to the
 * next sign. So a table with an odd number of signs loses its last one, and a
 * table that follows an odd number of signs loses all of its own, which lets
 * the open sign pair with the next one in the prose, as it does in a page
 * without the table. On saved pages this gave +1.66 page-points on
 * DocParsingBench and +1.18 on the held-out OmniDocBench pages, and changed
 * no page for the worse (bench/RESULTS.md, "Dollar signs in tables").
 */
export function isolateTableDollars(markdown: string): string {
  let out = "", last = 0, before = 0;
  for (const m of markdown.matchAll(TABLE_HTML)) {
    const prose = markdown.slice(last, m.index);
    let table = m[0];
    before += dollarsIn(prose);
    if (before % 2 === 1) table = table.replace(DOLLAR, "");
    else if (dollarsIn(table) % 2 === 1) {
      const k = table.lastIndexOf("$");
      table = table.slice(0, k) + table.slice(k + 1);
    }
    before += dollarsIn(table);
    out += prose + table;
    last = m.index + m[0].length;
  }
  return out + markdown.slice(last);
}

/** Roles whose line breaks carry meaning, so lines are not joined into one paragraph. */
const KEEP_LINE_BREAKS: ReadonlySet<TextRole> = new Set(["contents", "reference", "other"]);

/**
 * Indra's own Markdown with the text rules the fusion and toMarkdown apply to
 * text: the repairs of text-repairs.ts, a bare "<" becomes "&lt;", and the
 * spaces between Chinese or Japanese characters go. Math and table tags stay
 * as Indra wrote them.
 */
export function tidyIndraMarkdown(markdown: string): string {
  return isolateTableDollars(
    markdown
      .split(ENGINE_MATH)
      .map((part, i) => (i % 2 === 1 ? part : repairMarkdownText(part).replace(BARE_LESS_THAN, "&lt;").replace(UNSPACED_GAP, "$1$2")))
      .join(""),
  );
}

function lineMarkdown(line: Line): string {
  const text = line.segments
    .map((s) => (s.kind === "math" ? `$${s.text}$` : s.text.replace(MARKDOWN_SPECIAL, (c) => `\\${c}`).replace(LESS_THAN, "&lt;")))
    .reduce((out, part) => (out === "" ? part : CLOSING_PUNCTUATION.test(part) ? out + part : `${out} ${part}`), "");
  return text.replace(UNSPACED_GAP, "$1$2").replace(BULLET, "- ").replace(LINE_START, (marker) => `\\${marker}`);
}

/** Joins the lines of a paragraph, undoing hyphenation at line ends. */
function joinWrapped(lines: readonly string[]): string {
  return lines.reduce((text, line) => {
    if (text === "") return line;
    if (LIST_ITEM.test(line)) return `${text}\n${line}`;
    if (WRAPPED_WORD.test(text) && LOWERCASE_START.test(line)) return text.slice(0, -1) + line;
    if (UNSPACED_END.test(text) && UNSPACED_START.test(line)) return text + line;
    return `${text} ${line}`;
  }, "");
}

function fenced(code: string): string {
  const runs = code.match(BACKTICKS) ?? [];
  const fence = "`".repeat(Math.max(3, ...runs.map((r) => r.length + 1)));
  return `${fence}\n${code}\n${fence}`;
}

/**
 * True for a block the Markdown leaves out: page headers, footers and page
 * numbers ("furniture"), a formula region nobody could read, and a figure
 * whose text is part of the picture. ParseBench's references count the
 * furniture and DocParsingBench's do not; printing it costs 1.30 page-points
 * at Benchmars' page counts (bench/RESULTS.md, "Correction: headers, footers
 * and page numbers"). The blocks are still returned, with the role
 * "furniture".
 */
export function leftOutOfMarkdown(block: Block): boolean {
  if (block.kind === "text") return block.role === "furniture" || block.role === "unread-formula";
  return block.kind === "figure" && !block.textIsContent;
}

function blockMarkdown(block: Block): string {
  switch (block.kind) {
    case "table":
      return block.html;
    case "formula":
      return `$$\n${block.latex}\n$$`;
    case "code":
      return fenced(block.code);
    case "heading":
      return `${"#".repeat(block.level)} ${block.lines.map(lineMarkdown).join(" ")}`;
    case "figure":
      return leftOutOfMarkdown(block) ? "" : joinWrapped(block.lines.map(lineMarkdown));
    case "text": {
      if (leftOutOfMarkdown(block)) return "";
      const lines = block.lines.map(lineMarkdown);
      return KEEP_LINE_BREAKS.has(block.role) ? lines.join("  \n") : joinWrapped(lines);
    }
  }
}

export function toMarkdown(blocks: readonly Block[]): string {
  return isolateTableDollars(
    blocks
      .map(blockMarkdown)
      .filter((t) => t !== "")
      .join("\n\n"),
  );
}
