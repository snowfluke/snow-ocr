// Downloads files of a Hugging Face dataset into a folder, checking each
// file's size, and its SHA-256 when Hugging Face stores it in LFS. Files
// already present with the right size are skipped, so a stopped run resumes.
// Usage: bun bench/fetch-hf.ts <owner/dataset> <dest-dir> [path-prefix | @file-with-paths ...]
// (throwaway data script)
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

type TreeEntry = { type: "file" | "directory"; path: string; size: number; lfs?: { oid: string; size: number } };

const [repo, dest, ...prefixes] = process.argv.slice(2);
if (!repo || !dest) throw new Error("usage: bun bench/fetch-hf.ts <owner/dataset> <dest-dir> [path-prefix...]");
const NEXT_LINK = /<([^>]+)>;\s*rel="next"/;

async function tree(): Promise<TreeEntry[]> {
  const out: TreeEntry[] = [];
  let url: string | null = `https://huggingface.co/api/datasets/${repo}/tree/main?recursive=true`;
  while (url) {
    const res: Response = await fetch(url);
    if (!res.ok) throw new Error(`GET ${url}: ${res.status}`);
    out.push(...((await res.json()) as TreeEntry[]));
    url = NEXT_LINK.exec(res.headers.get("link") ?? "")?.[1] ?? null;
  }
  return out;
}

// A prefix written @<file> names a file with one path per line; those paths must match in full.
const listed = new Set(prefixes.filter((p) => p.startsWith("@")).flatMap((p) => readFileSync(p.slice(1), "utf8").split("\n").filter(Boolean)));
const plain = prefixes.filter((p) => !p.startsWith("@"));
const files = (await tree()).filter((e) => e.type === "file" && (prefixes.length === 0 || listed.has(e.path) || plain.some((p) => e.path.startsWith(p))));
const total = files.reduce((a, f) => a + f.size, 0);
console.log(`${repo}: ${files.length} files, ${(total / 2 ** 20).toFixed(1)} MiB`);

let done = 0;
let failed = 0;
async function fetchOne(f: TreeEntry): Promise<void> {
  const file = path.join(dest, f.path);
  if (existsSync(file) && statSync(file).size === f.size) return;
  mkdirSync(path.dirname(file), { recursive: true });
  const url = `https://huggingface.co/datasets/${repo}/resolve/main/${f.path.split("/").map(encodeURIComponent).join("/")}`;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`GET ${f.path}: ${res.status}`);
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.length !== f.size) throw new Error(`${f.path}: ${bytes.length} bytes, expected ${f.size}`);
      if (f.lfs) {
        const hash = createHash("sha256").update(bytes).digest("hex");
        if (hash !== f.lfs.oid) throw new Error(`${f.path}: SHA-256 ${hash}, expected ${f.lfs.oid}`);
      }
      await Bun.write(file, bytes);
      return;
    } catch (e) {
      if (attempt >= 3) {
        failed++;
        console.error(`FAILED ${e instanceof Error ? e.message : String(e)}`);
        return;
      }
    }
  }
}

const queue = [...files];
await Promise.all(
  Array.from({ length: 8 }, async () => {
    for (let f = queue.shift(); f; f = queue.shift()) {
      await fetchOne(f);
      if (++done % 200 === 0) console.log(`${done}/${files.length}`);
    }
  }),
);
console.log(`done ${done}/${files.length}, failed ${failed}`);
if (failed) process.exit(1);
