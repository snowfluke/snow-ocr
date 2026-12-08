# Inline-math quality per source: each reference inline formula ($...$) is
# matched to the closest unused formula of the output, by edit distance on
# normalized LaTeX (OmniDocBench-style NED). Unmatched reference formulas
# count as distance 1. Word F1 cannot see this: the scorer deletes all math.
# Usage: python3 -I bench/inline-math-quality.py <name>=<dir-or-cache> ...
#   a cache name reads bench/cache/<name>/*.json (result.markdown);
#   a folder reads <key>.md files written by score-fusion.ts MD_DIR.
# (throwaway measurement script)
import hashlib, json, os, re, sys

ROOT = os.path.dirname(os.path.abspath(__file__))
INLINE = re.compile(r"(?<![\\$])\$(?!\$)([^$]+?)(?<!\\)\$(?!\$)")
DROP = re.compile(r"\\(left|right|mathrm|mathbf|boldsymbol|bf|rm|text|operatorname\*?|displaystyle|textstyle|quad|qquad|,|;|!| )")
SPACE = re.compile(r"\s+")

def norm(t):
    t = DROP.sub("", t)
    t = SPACE.sub("", t)
    return t.replace("{", "").replace("}", "")

def lev(a, b):
    if len(a) < len(b): a, b = b, a
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]

def ned(a, b):
    m = max(len(a), len(b))
    return 0.0 if m == 0 else lev(a, b) / m

def formulas(md):
    md = re.sub(r"\$\$[\s\S]*?\$\$", " ", md)
    return [norm(m.group(1)) for m in INLINE.finditer(md) if norm(m.group(1))]

def key(i): return hashlib.sha1(i.encode()).hexdigest()[:20]

bench = json.load(open(os.path.join(ROOT, "data/benchmars-ocr.en.json")))
items = [it for it in bench["samples"]["items"] if formulas(it["reference"])]
sources = dict(a.split("=", 1) for a in sys.argv[1:])
print(f"pages with inline math in the reference: {len(items)}, formulas: {sum(len(formulas(i['reference'])) for i in items)}")
for name, src in sources.items():
    total = n = extra = found = 0
    for it in items:
        k = key(it["id"])
        if os.path.isdir(src):
            p = os.path.join(src, k + ".md")
            md = open(p).read() if os.path.exists(p) else ""
        else:
            p = os.path.join(ROOT, "cache", src, k + ".json")
            r = json.load(open(p)).get("result") if os.path.exists(p) else None
            md = (r or {}).get("markdown") or ""
        ref, out = formulas(it["reference"]), formulas(md)
        pairs = sorted((ned(a, b), i, j) for i, a in enumerate(ref) for j, b in enumerate(out))
        ui, uj, dist = set(), set(), {}
        for d, i, j in pairs:
            if i in ui or j in uj: continue
            ui.add(i); uj.add(j); dist[i] = d
        total += sum(dist.get(i, 1.0) for i in range(len(ref)))
        n += len(ref); found += len(out); extra += len(out) - len(uj)
    print(f"{name:16} mean NED {total / n:.4f}  (lower is better)  formulas output {found}, unmatched output {extra}")
