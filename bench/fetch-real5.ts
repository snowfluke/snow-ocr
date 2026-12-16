// Downloads the files listed in data/real5-plan.json (bench/make-real5-sets.ts) into data/real5/,
// checks each file's size and sha256, and skips files already present and correct.
// Usage: bun bench/fetch-real5.ts
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import type { Real5File } from "./make-real5-sets.ts";

const BASE = "https://huggingface.co/datasets/PaddlePaddle/Real5-OmniDocBench/resolve/main/";
const PARALLEL = 4;
const dataDir = path.join(import.meta.dir, "data");
const plan: Real5File[] = JSON.parse(await readFile(path.join(dataDir, "real5-plan.json"), "utf8"));

const sha256 = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");
const isGood = (b: Uint8Array, f: Real5File) => b.byteLength === f.size && sha256(b) === f.sha256;

let done = 0;
async function fetchOne(f: Real5File): Promise<void> {
  const out = path.join(dataDir, "real5", f.file);
  if (existsSync(out) && isGood(new Uint8Array(await readFile(out)), f)) return void done++;
  const url = BASE + f.hfPath.split("/").map(encodeURIComponent).join("/");
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${f.hfPath}`);
  const body = new Uint8Array(await res.arrayBuffer());
  if (!isGood(body, f)) throw new Error(`size or sha256 mismatch: ${f.hfPath}`);
  await mkdir(path.dirname(out), { recursive: true });
  await writeFile(out, body);
  if (++done % 50 === 0) console.log(`${done}/${plan.length}`);
}

const queue = [...plan];
await Promise.all(Array.from({ length: PARALLEL }, async () => { for (let f = queue.shift(); f; f = queue.shift()) await fetchOne(f); }));
console.log(`${done}/${plan.length} files present and verified`);
