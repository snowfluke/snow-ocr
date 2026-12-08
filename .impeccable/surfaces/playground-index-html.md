---
version: 1
slug: "playground-index-html"
primary_target: "playground/index.html"
related_targets: ["playground/app.ts"]
---

# Playground

Scope: playground/index.html and playground/app.ts, the in-browser snow-ocr demo. Visitor mode: Operate.

Audience and job: a developer drops their own image or PDF, reads the Markdown, judges whether snow-ocr reads their documents well, then installs it.

Constraints: files stay in the browser; the page downloads quick mode's 35 MB on load and document mode's 253 MB in the background, with Pause and Cancel; the Indra weights license warning is on the page; no benchmark figure is shown as the playground's own.

## Direction contract

THESIS: The page and its reading are one object; the category default shows an upload box and a text dump with no link between them.

OWN-WORLD: Snow field notebook. Cold white ground, blue-black ink, one glacier blue for actions, selection and the lit region; a deep ice-shadow header band. System sans for interface and preview, mono only for raw Markdown.

STORY: The visitor sees the sample read, points at a block, watches its region light on the page, then reads their own file.

FIRST VIEWPORT: Header band with mark, name and links; under it, on the paper ground, the mode switch and file button, then the model and read status lines; below, two equal panes: page left, Markdown right with Preview and Markdown tabs, Copy and Download. The sample page is read in quick mode as soon as its models are ready. (Amended: the controls stay on the paper ground, where their states use the palette's state colours, and the status lines sit above the 78vh panes so they stay in view while a read runs.)

FORM: candidate 5 of 7, snow field notebook; seed:e27f087352e26112

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
