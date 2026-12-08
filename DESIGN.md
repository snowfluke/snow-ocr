---
name: snow-ocr
description: The in-browser playground that reads an image or a PDF into Markdown beside the page.
colors:
  ground: "oklch(97.2% 0.007 240)"
  paper: "oklch(99.6% 0.002 240)"
  ink: "oklch(24% 0.03 252)"
  ink-2: "oklch(45% 0.025 250)"
  line: "oklch(87% 0.012 245)"
  glacier: "oklch(50% 0.13 245)"
  glacier-strong: "oklch(43% 0.13 248)"
  glacier-wash: "oklch(55% 0.13 245 / 0.16)"
  band: "oklch(27% 0.05 250)"
  on-band: "oklch(97% 0.01 240)"
  danger: "oklch(50% 0.17 27)"
typography:
  name:
    fontFamily: "system-ui, -apple-system, \"Segoe UI\", Roboto, sans-serif"
    fontSize: "1.375rem"
    fontWeight: 400
  body:
    fontFamily: "system-ui, -apple-system, \"Segoe UI\", Roboto, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: "system-ui, -apple-system, \"Segoe UI\", Roboto, sans-serif"
    fontSize: "1rem"
    fontWeight: 550
  small:
    fontFamily: "system-ui, -apple-system, \"Segoe UI\", Roboto, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
  fine:
    fontFamily: "system-ui, -apple-system, \"Segoe UI\", Roboto, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
  raw:
    fontFamily: "ui-monospace, \"SF Mono\", Menlo, Consolas, monospace"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.6
rounded:
  page: "4px"
  inner: "6px"
  control: "8px"
  pane: "12px"
spacing:
  pane-gap: "20px"
  page-inline: "clamp(16px, 4vw, 40px)"
components:
  button:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "8px 16px"
    height: "40px"
  button-primary:
    backgroundColor: "{colors.glacier}"
    textColor: "{colors.paper}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "8px 16px"
    height: "40px"
  button-primary-hover:
    backgroundColor: "{colors.glacier-strong}"
  button-small:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.small}"
    rounded: "{rounded.control}"
    padding: "5px 12px"
    height: "34px"
  mode-switch-option:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink-2}"
    typography: "{typography.label}"
    rounded: "{rounded.inner}"
    padding: "7px 14px"
  mode-switch-option-checked:
    backgroundColor: "{colors.glacier}"
    textColor: "{colors.paper}"
  tab:
    textColor: "{colors.ink-2}"
    typography: "{typography.label}"
    rounded: "{rounded.inner}"
    padding: "5px 12px"
    height: "34px"
  tab-selected:
    backgroundColor: "{colors.glacier-wash}"
    textColor: "{colors.glacier-strong}"
  pane:
    backgroundColor: "{colors.paper}"
    rounded: "{rounded.pane}"
  header-band:
    backgroundColor: "{colors.band}"
    textColor: "{colors.on-band}"
    padding: "18px clamp(16px, 4vw, 40px)"
  block-lit:
    backgroundColor: "{colors.glacier-wash}"
    rounded: "{rounded.inner}"
---

# Design System: snow-ocr

Source of truth: `playground/app.css` (`:root` custom properties), `playground/index.html`, `playground/app.ts`. This file records the playground as built on 2026-12-08.

## Overview

**Creative North Star: "Snow field notebook"**

The page and its reading are one object. The visitor sees a page on the left and its Markdown on the right, and a block of Markdown and its region on the page light together. The ground is cold white, the text is blue-black ink, one glacier blue marks actions, selection and the lit region, and a dark blue band holds the header.

Density is moderate: one toolbar, two status lines, two equal panes. There are no decorative elements. Every element on the page carries a control, a status, the page, or its Markdown.

**Key Characteristics:**
- One accent hue (glacier, hue 245) for actions, selection and the lit region.
- Paper panes on a slightly darker ground, with a soft shadow and no border.
- System sans for all interface and preview text; mono only for raw Markdown and code.
- Three text tiers on the ground (Ink, Ink 2, Glacier Strong for links and the selected tab) and one on the band (On Band).

## Colors

A cool, low-chroma neutral set at hue 240 to 252, with one blue accent and one red for failure. OKLCH is the canonical format.

### Primary
- **Glacier** (oklch(50% 0.13 245)): primary button, checked mode option, progress bar value, focus outline, lit region stroke.
- **Glacier Strong** (oklch(43% 0.13 248)): primary button hover, links, selected tab text.
- **Glacier Wash** (oklch(55% 0.13 245 / 0.16)): lit block background, lit region fill, selected tab background, text selection.

### Neutral
- **Ground** (oklch(97.2% 0.007 240)): page background behind the panes.
- **Paper** (oklch(99.6% 0.002 240)): panes, default buttons, mode switch track, text on glacier.
- **Ink** (oklch(24% 0.03 252)): primary text.
- **Ink 2** (oklch(45% 0.025 250)): status lines, notes, page labels, footer, unselected tabs and mode options.
- **Line** (oklch(87% 0.012 245)): control borders, table row dividers, progress track, scrollbar thumb.
- **Band** (oklch(27% 0.05 250)): header band background. At 55% alpha it is the drop overlay.
- **On Band** (oklch(97% 0.01 240)): all text and links on the band.

### Tertiary
- **Danger** (oklch(50% 0.17 27)): the whole status line when a model download or a read fails.

### Named Rules
**The One Blue Rule.** Glacier and its two variants are the only chromatic interface colours, apart from Danger for failure. Use them for actions, selection, progress, links and the lit region. The one other blue is the logo mark on the band (oklch(80% 0.09 238)).

**The Text Tier Rule.** Use two or three text colour tiers. On the ground they are Ink, Ink 2 and Glacier Strong (links, selected tab); on the band, On Band. Danger is a failure state, not a tier. Do not add more shades or opacity steps for text.

## Typography

**Interface and preview font:** system sans (`system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`).
**Raw Markdown font:** system mono (`ui-monospace, "SF Mono", Menlo, Consolas, monospace`).

The root size is 16px. There is no display role: the largest interface text is the product name in the band.

### Hierarchy
- **Name** (400, 1.375rem): "snow-ocr" in the band; it differs from the tagline by size only.
- **Body** (400, 1rem, line-height 1.6): preview text; preview paragraphs and lists max 75ch.
- **Label** (550, 1rem): buttons, mode options, tabs, band links.
- **Small** (400, 0.9375rem): band tagline, page note, small buttons (at 550).
- **Fine** (400, 0.875rem): page labels, footer.
- **Raw** (mono 400, 0.875rem, line-height 1.6): the Markdown tab; `code` in the preview at 0.9em.

Preview headings render the document's own structure: h1 1.5rem, h2 1.25rem, h3 1.0625rem, line-height 1.25. Status lines, the pager and tables use `font-variant-numeric: tabular-nums`.

### Named Rules
**The One Method Rule.** Show each level of hierarchy with one method: size, weight, or colour. Never combine all three.

**The Mono Is Raw Rule.** Mono appears only where the text is raw Markdown or code. Do not use mono for labels, numbers or decoration.

## Layout

The page is a column: header band, `main` (max-width 1480px, inline padding `clamp(16px, 4vw, 40px)`, 14px row gap), footer. In `main`, the order is toolbar (mode switch, Choose a file), model status line, read status line, then the panes. Status lines sit above the panes so they stay in view during a read.

The panes are a two-column grid, `repeat(2, minmax(0, 1fr))`, 20px gap (`--pane-gap`). The page is left, the Markdown right. The page image and the Markdown output each cap at 78vh, and the output scrolls inside its pane (`overflow: auto`, `overscroll-behavior: contain`, `scrollbar-gutter: stable`).

At 860px and below the panes stack in one column, the 78vh caps are removed, and the output keeps a 240px minimum height.

Sections are separated by whitespace. Borders are on controls only, and dividers are only between table rows. Flex rows that can overflow wrap (`flex-wrap: wrap`), text-holding flex items have `min-width: 0`, and long text breaks with `overflow-wrap: anywhere`.

## Elevation & Depth

Depth is a tonal step plus one soft shadow: Paper panes sit on Ground. Controls are flat. The only other shadow is on the drop overlay card.

### Shadow Vocabulary
- **Pane** (`box-shadow: 0 1px 2px oklch(30% 0.04 250 / 0.06), 0 8px 24px oklch(30% 0.04 250 / 0.06)`): the two panes.
- **Drop card** (`box-shadow: 0 12px 32px oklch(20% 0.05 250 / 0.25)`): the "Drop the file to read it" card over the Band overlay.

## Shapes

Corners are rounded in four steps: 4px for the page image and the focus outline, 6px for items inside a control (mode option, tab, lit block), 8px (`--radius`) for controls, 12px for panes and the drop card. Region rectangles on the page use `rx` of the larger of 4 and page width / 300, in page units.

## Components

### Buttons
- **Shape:** 8px radius, 1px Line border, min-width 88px, min-height 40px.
- **Default:** Paper background, Ink text, Label type.
- **Primary** ("Convert", min-width 120px, at the toolbar's right end): Glacier background and border, Paper text. It is the only action that reads.
- **Choose a file:** a default button: a `label` around a visually hidden file input; focus on the input outlines the label.
- **Small** (status, samples, zoom, pager, Copy, Download): min-width 72px, min-height 34px, 0.9375rem.
- **Hover** (inside `@media (hover: hover)`): border becomes Glacier; primary background becomes Glacier Strong.
- **Disabled:** opacity 0.5. During a read, "Choose a file" gets `aria-disabled="true"`.
- **Copy:** text changes to "Copied" for 1.8 s.

### Mode switch
A `fieldset` of two radios, Quick and Document, on a Paper track with a 1px Line border and 3px padding. Each option is min-width 96px. Checked: Glacier background, Paper text. Unchecked: Ink 2, Ink on hover. Disabled during a read at opacity 0.5. Changing the mode reads nothing; Convert reads in the chosen mode.

### Samples
"Samples" in Ink 2, then three small buttons: Page, PDF, Curled photo (made from the sample page by `scripts/sample-photo`). The chosen sample has `aria-pressed="true"`: Glacier Wash background, Glacier border, Glacier Strong text. Choosing a sample or a file loads it into the page pane and reads nothing; the Page sample is chosen on load.

### Model status line
One line of Ink 2 text with a progress bar (max 320px, 6px high, Line track, Glacier value) and small buttons. The states are those of `ModelState` in `app.ts`:

| State | Text | Controls |
|---|---|---|
| waiting, downloading | "Downloading the … models: N of about M MB" ("in the background" for document mode); "Loading … from this browser" from cache | progress; Pause and Cancel for document mode only |
| paused | "The … download is paused at N of about M MB" | progress, Resume, Cancel |
| held (data-saver) | "Document mode needs about M MB of models, and they download when you choose Download." | Download |
| cancelled | "The … download is cancelled, and a … read starts it again." | Download |
| failed | "The … models did not download: …" in Danger | Try again |
| ready | line hidden | none |

### Read status line
Same style as the model line. It shows "Convert reads NAME in … mode." before a read, "… reads this file when its models finish downloading." while a read waits (the controls stay free, and a new choice drops the waiting read), "Reading page N of M: S s" or "Reading the page: S s" with an indeterminate progress bar while a read runs, then "Read N pages in T s" or "Read the page in T s". A failed read shows "The read stopped: …" in Danger with a Try again button.

### Panes
Paper, 12px radius, Pane shadow, no border. The pane head is min-height 56px with 10px 16px padding.
- **Page pane:** the page as an SVG image with one `rect` per block region. Zoom out, the level ("Fit", 150%, 200%, 300%) and Zoom in sit in its head; zoomed, the page scrolls inside the pane. The pager (Previous, "Page N of M", Next) shows for PDFs only. When snow-ocr transformed the page, regions are not drawn and an Ink 2 note says so.
- **Markdown pane:** tabs (Preview, Markdown) left, Copy and Download right. Tabs follow the ARIA tab pattern with left and right arrow keys. Preview renders the Markdown with KaTeX for math; tables have dividers between rows only and a bold first row. The Markdown tab shows the raw text in mono.
- **Page label:** for a multi-page read, the preview puts "Page N" (Fine, Ink 2) before each page's blocks. It is a data marker and the scroll target for the pager, not a heading style.

### Signature: two-way block and region light
Each preview block that matches a page region gets a key, and the matching `rect` shares it.
- Pointing at a block lights it (Glacier Wash background, 6px radius) and its region (Glacier Wash fill, 2px Glacier stroke). Pointing at a region lights both the same way.
- Tap or keyboard focus on a block lights both and scrolls the region into view. Click on a region scrolls its block into view. Regions are not focusable.
- If the lit block is on another page, the page pane switches to that page.
- On hover-capable devices, hovering the page pane outlines all regions faintly (Glacier at 28% alpha), so the visitor sees what can be pointed at.
- Fill and stroke transitions are 160ms `cubic-bezier(0.2, 0.8, 0.2, 1)`; `prefers-reduced-motion: reduce` removes all transitions.

### Header band and logo
The band is Band with On Band text: the logo, the name, one tagline sentence, and GitHub and npm links (550, underline on hover).

The logo (`assets/logo.svg`) is four rounded scanner corner brackets around a six-armed snowflake, 48 by 48 viewBox. In the band it is inline SVG at 40px with `stroke="currentColor"`, coloured oklch(80% 0.09 238) so it reads on Band. Standalone (`assets/logo.svg`, `playground/favicon.svg`) it is stroked #2F6CB3.

### Focus
2px Glacier outline, 2px offset, 4px radius on every focusable element. On the band the outline is On Band.

## Do's and Don'ts

### Do:
- **Do** take every colour from the `:root` custom properties in `playground/app.css`.
- **Do** separate sections with whitespace; put borders on controls only and dividers only between data rows.
- **Do** put every hover style inside `@media (hover: hover)`, and give the block and region light a tap and focus equivalent.
- **Do** follow Defensive CSS: wrapping flex rows, `min-width: 0` on text items, `minmax(0, 1fr)` tracks, min-height and min-width on buttons.

### Don't:
- **Don't** use eyebrow labels, gradient text, decorative mono labels, or emoji as icons.
- **Don't** use mono for anything except raw Markdown and code.
- **Don't** add a second accent hue or a fourth text tier on the ground.
- **Don't** wrap content in bordered containers.
