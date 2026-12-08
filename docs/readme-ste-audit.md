# ASD-STE100 audit report

- Document: `README.md`
- ASD source and issue: ASD-STE100 Issue 9 (2025-01-15), rules as summarized by the local ste100 skill. No licensed copy of the standard was read.
- Dictionary/glossary and version: none available. Vocabulary is not verified.
- Mechanical scan: `python3 scripts/audit_ste.py README.md --procedural` run on 2026-12-04 after the second-round edits (inline math, spacing, scorer fix), exit status nonzero, all findings triaged: yes
- Reviewer/date: Claude (agent), 2026-12-04
- Gate re-run after last fix: yes
- Result: `STE findings unresolved`

## Findings

| Severity | Location | Rule | Evidence | Correction/status |
|---|---|---|---|---|
| UNVERIFIED | README.md, all prose | STE-1 vocabulary | No ASD dictionary or project glossary is available | Open. Check words such as "fused", "arbitration", "fitted", "overstate" against a licensed dictionary |
| MINOR | README.md, "Measured results" | STE-1 technical terms | Benchmark and product names (Benchmars, Unlimited-OCR-2, SGLang, Transformers) | Kept as literals (names) |
| — | README.md, paragraphs and list items | STE-05.1 sentence length | The script counted whole paragraphs and list items as one sentence | Dismissed: a per-sentence count shows every procedure step at 20 words or fewer and every descriptive sentence at 25 or fewer |
| — | README.md, "How snow-ocr reads a page" and "Measured results" (new text) | STE-05.1 sentence length | Same script behavior: whole list items and paragraphs counted as one sentence | Dismissed: each new sentence has 21 words or fewer |
| — | README.md lines 32–37 (5 hits) | STE-08.1 semicolon | Semicolons inside the TypeScript code block | Dismissed: literal code |

## Accepted exceptions

| Finding | Reason accepted | Approver | Date |
|---|---|---|---|

## Final gate

- [x] Source fidelity checked: numbers match `bench/RESULTS.md` and the benchmark summaries.
- [x] Content classification checked: procedures are numbered lists in imperative form, descriptions are separate.
- [ ] Vocabulary checked against authoritative data (no source available, recorded as `UNVERIFIED`).
- [x] Grammar and sentence forms checked: active voice, no contractions, no progressive forms in prose.
- [x] Procedures and descriptions checked.
- [x] Terminology ledger: "worker", "pool", "page", "document mode", "quick mode", "region arbitration", "line vote" used for one meaning each.
- [x] Safety instructions: none in the document.
- [x] Punctuation and word count checked.
- [x] Mechanical scan findings all triaged.
- [ ] Accepted exceptions recorded with approver: the `UNVERIFIED` finding needs an approver.
