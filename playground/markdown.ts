// Renders snow-ocr's Markdown for the preview: marked for the Markdown, KaTeX
// for $...$ and $$...$$, and an allowlist that keeps only the tags Markdown
// and snow-ocr's tables produce. The HTML comes from the reading of a file the
// visitor chose, so nothing in it may run: every attribute but a table cell's
// span is dropped, and math is set by KaTeX after the allowlist has run.
import katex from "katex";
import { Marked, type TokenizerAndRendererExtension } from "marked";

const ALLOWED = new Set(["p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote", "pre", "code", "em", "strong", "del", "br", "hr", "table", "thead", "tbody", "tr", "th", "td", "sup", "sub", "a"]);
const KEPT_ATTRIBUTES: Record<string, ReadonlySet<string>> = { td: new Set(["colspan", "rowspan"]), th: new Set(["colspan", "rowspan"]) };

/** A marker for formula `n` that survives Markdown and the allowlist as plain text. */
const marker = (n: number) => `⁣MATH${n}⁣`;
const WEB_LINK = /^https?:/i;
const MARKER = /⁣MATH(\d+)⁣/g;
const DISPLAY_MATH = /^\$\$([\s\S]+?)\$\$/;
const INLINE_MATH = /^\$([^$\n]+?)\$/;
/** Where display math can start: `$$` at the start of a line. */
const DISPLAY_START = /^\$\$/m;

/** Formulas found while one document renders, in marker order. */
let formulas: { tex: string; display: boolean }[] = [];

const math = (name: string, level: "block" | "inline", rule: RegExp, display: boolean): TokenizerAndRendererExtension => ({
  name,
  level,
  // A block hook that fired on every $ would end a paragraph before each inline formula.
  start: (src) => (display ? src.match(DISPLAY_START)?.index : src.indexOf("$")),
  tokenizer(src) {
    const m = rule.exec(src);
    return m ? { type: name, raw: m[0], text: m[1]!.trim() } : undefined;
  },
  renderer(token) {
    formulas.push({ tex: token.text, display });
    return display ? `<p>${marker(formulas.length - 1)}</p>` : marker(formulas.length - 1);
  },
});

const marked = new Marked({ gfm: true, extensions: [math("displayMath", "block", DISPLAY_MATH, true), math("inlineMath", "inline", INLINE_MATH, false)] });

/** Keeps only allowed elements and attributes; a disallowed element keeps its text. */
function allowlisted(node: Node): void {
  for (const child of [...node.childNodes]) {
    if (child.nodeType === Node.COMMENT_NODE) {
      child.remove();
      continue;
    }
    if (!(child instanceof Element)) continue;
    allowlisted(child);
    const tag = child.tagName.toLowerCase();
    if (!ALLOWED.has(tag)) {
      child.replaceWith(...child.childNodes);
      continue;
    }
    for (const attr of [...child.attributes]) {
      const keep = KEPT_ATTRIBUTES[tag]?.has(attr.name) || (tag === "a" && attr.name === "href" && WEB_LINK.test(attr.value));
      if (!keep) child.removeAttribute(attr.name);
    }
    if (tag === "a") child.setAttribute("rel", "noreferrer noopener");
  }
}

/** The Markdown as safe preview HTML, with its math set. */
export function renderMarkdown(markdown: string): DocumentFragment {
  formulas = [];
  const html = marked.parse(markdown, { async: false });
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  allowlisted(doc.body);
  const setMath = doc.body.innerHTML.replace(MARKER, (_, n: string) => {
    const f = formulas[Number(n)]!;
    return katex.renderToString(f.tex, { displayMode: f.display, throwOnError: false, output: "htmlAndMathml", trust: false });
  });
  const template = document.createElement("template");
  template.innerHTML = setMath;
  return template.content;
}
