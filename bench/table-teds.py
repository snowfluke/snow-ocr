# TEDS (tree-edit-distance similarity, as in PubTabNet and OmniDocBench) of
# each table reader on the OmniDocBench table pages. Each reference table is
# matched to the reader's most similar unused table on the same page; an
# unmatched reference table scores 0. TEDS-S ignores cell text.
# Usage: python3 -I bench/table-teds.py paddle paddle-accurate indra
# (throwaway measurement script; Zhang-Shasha tree edit distance, no packages)
import json, os, sys
from html.parser import HTMLParser

ROOT = os.path.dirname(os.path.abspath(__file__))

class Node:
    def __init__(self, tag, colspan=1, rowspan=1):
        self.tag, self.colspan, self.rowspan, self.text, self.children = tag, colspan, rowspan, "", []

class TableParser(HTMLParser):
    def __init__(self):
        super().__init__(); self.root = None; self.stack = []
    def handle_starttag(self, tag, attrs):
        if tag not in ("table", "tr", "td", "th"): return
        a = dict(attrs)
        n = Node("td" if tag == "th" else tag, int(a.get("colspan") or 1), int(a.get("rowspan") or 1))
        if tag == "table":
            if self.root is None: self.root = n; self.stack = [n]
            return
        if not self.stack: return
        if tag == "tr":
            while len(self.stack) > 1: self.stack.pop()
        self.stack[-1].children.append(n); self.stack.append(n)
    def handle_endtag(self, tag):
        if tag in ("td", "th", "tr") and len(self.stack) > 1: self.stack.pop()
    def handle_data(self, data):
        if self.stack and self.stack[-1].tag == "td": self.stack[-1].text += data

def parse(html):
    p = TableParser(); p.feed(html); return p.root or Node("table")

def postorder(root):
    nodes, lmd = [], []
    def walk(n):
        first = None
        for c in n.children:
            l = walk(c)
            if first is None: first = l
        nodes.append(n); idx = len(nodes) - 1
        lmd.append(idx if first is None else first)
        return lmd[idx]
    walk(root)
    return nodes, lmd

def lev(a, b):
    if len(a) < len(b): a, b = b, a
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1): cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]

def rename(a, b, structure_only):
    if a.tag != b.tag: return 1.0
    if a.tag != "td": return 0.0
    if (a.colspan, a.rowspan) != (b.colspan, b.rowspan): return 1.0
    if structure_only: return 0.0
    x, y = " ".join(a.text.split()), " ".join(b.text.split())
    m = max(len(x), len(y))
    return 0.0 if m == 0 else lev(x, y) / m

def ted(t1, t2, structure_only):
    n1, l1 = postorder(t1); n2, l2 = postorder(t2)
    kr1 = [i for i in range(len(n1)) if not any(l1[j] == l1[i] for j in range(i + 1, len(n1)))]
    kr2 = [j for j in range(len(n2)) if not any(l2[k] == l2[j] for k in range(j + 1, len(n2)))]
    td = [[0.0] * len(n2) for _ in n1]
    for i in kr1:
        for j in kr2:
            a0, b0 = l1[i], l2[j]
            fd = [[0.0] * (j - b0 + 2) for _ in range(i - a0 + 2)]
            for x in range(1, i - a0 + 2): fd[x][0] = fd[x - 1][0] + 1
            for y in range(1, j - b0 + 2): fd[0][y] = fd[0][y - 1] + 1
            for x in range(1, i - a0 + 2):
                for y in range(1, j - b0 + 2):
                    ii, jj = a0 + x - 1, b0 + y - 1
                    if l1[ii] == a0 and l2[jj] == b0:
                        fd[x][y] = min(fd[x - 1][y] + 1, fd[x][y - 1] + 1, fd[x - 1][y - 1] + rename(n1[ii], n2[jj], structure_only))
                        td[ii][jj] = fd[x][y]
                    else:
                        fd[x][y] = min(fd[x - 1][y] + 1, fd[x][y - 1] + 1, fd[l1[ii] - a0][l2[jj] - b0] + td[ii][jj])
    return td[-1][-1], max(len(n1), len(n2))

def teds(a, b, structure_only):
    d, n = ted(parse(a), parse(b), structure_only)
    return 1 - d / n

omni = json.load(open(os.path.join(ROOT, "data/omnidocbench/OmniDocBench.json")))
sample = json.load(open(os.path.join(ROOT, "data/omnidocbench/sample.json")))
refs = {}
for p in omni:
    name = p["page_info"]["image_path"]
    if name in sample["table_pages"]:
        refs[name] = [d["html"] for d in p["layout_dets"] if d["category_type"] == "table" and not d.get("ignore") and d.get("html")]
print(f"pages {len(refs)}, reference tables {sum(len(v) for v in refs.values())}")
for reader in sys.argv[1:]:
    out = json.load(open(os.path.join(ROOT, "cache", f"omni-tables-{reader}.json")))
    score = {False: 0.0, True: 0.0}; n = 0; found = 0; cpu = 0
    for name, ref_tables in refs.items():
        got = out[name]["tables"]; cpu += out[name]["cpuMs"]; found += len(got)
        for so in (False, True):
            pairs = sorted(((teds(r, g, so), i, j) for i, r in enumerate(ref_tables) for j, g in enumerate(got)), reverse=True)
            ui, uj = set(), set()
            for s, i, j in pairs:
                if i in ui or j in uj: continue
                ui.add(i); uj.add(j); score[so] += s
        n += len(ref_tables)
    print(f"{reader:16} TEDS {score[False] / n:.4f}  TEDS-S {score[True] / n:.4f}  tables output {found}  CPU s per page {cpu / len(refs) / 1000:.1f}")
