// Times one ONNX model on one execution provider and compares its first output
// with the CPU's, so a GPU provider that runs but computes something else is
// caught (DirectML once lost 72% of the text without an error).
//
//   bun bench/gpu-probe.ts <model.onnx> <provider> <shape>[,<shape>...] [runs]
//
// provider: cpu | cuda | webgpu | dml, with an optional ":<n>" deviceId. The
// WebGPU provider takes no adapter choice (it rejects powerPreference). On NakaNino DirectML
// adapter 0 is the Intel UHD and 1 the RTX 3050 (bench/RESULTS.md, 2026-12-05).
// RTX memory is read from nvidia-smi after the runs, to show which card ran it.
// shape: dims of the image input, such as
// 1x3x800x800; several shapes are run in turn, to see the cost of new shapes.
// Other float inputs are filled for PP-DocLayout: a name with "shape" gets
// [h, w], one with "scale" gets [1, 1].
// ponytail: random image input, not a real page; output agreement is checked
// on noise, which some models handle with different numerics than on text.
import { execFileSync } from "node:child_process";
import * as ort from "onnxruntime-node";

const [modelPath, provider = "cpu", shapeArg = "1x3x800x800", runsArg = "10"] = process.argv.slice(2);
if (!modelPath) throw new Error("usage: bun bench/gpu-probe.ts <model.onnx> <provider> <shape>[,<shape>] [runs]");
const shapes = shapeArg.split(",").map((s) => s.split("x").map(Number));
const runs = Number(runsArg);
const threads = Number(process.env.THREADS ?? 2);

function seeded(n: number, seed: number): Float32Array {
  const out = new Float32Array(n);
  let x = seed >>> 0 || 1;
  for (let i = 0; i < n; i++) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    out[i] = ((x >>> 0) / 0xffffffff) * 2 - 1;
  }
  return out;
}

function providerOf(spec: string): ort.InferenceSession.ExecutionProviderConfig {
  const [name, suffix] = spec.split(":");
  if (suffix === undefined) return name!;
  return { name, deviceId: Number(suffix) } as never;
}

function rtxMemoryMiB(): string {
  try {
    return execFileSync("nvidia-smi", ["--query-gpu=memory.used", "--format=csv,noheader,nounits"]).toString().trim();
  } catch {
    return "no nvidia-smi";
  }
}

async function open(spec: string): Promise<ort.InferenceSession> {
  return ort.InferenceSession.create(modelPath!, {
    executionProviders: [providerOf(spec)],
    intraOpNumThreads: threads,
    interOpNumThreads: 1,
    graphOptimizationLevel: "all",
    logSeverityLevel: 2,
  });
}

function feedsFor(session: ort.InferenceSession, shape: number[]): Record<string, ort.Tensor> {
  const feeds: Record<string, ort.Tensor> = {};
  const [, , h = 0, w = 0] = shape;
  for (const name of session.inputNames) {
    if (/shape/i.test(name)) feeds[name] = new ort.Tensor("float32", new Float32Array([h, w]), [1, 2]);
    else if (/scale/i.test(name)) feeds[name] = new ort.Tensor("float32", new Float32Array([1, 1]), [1, 2]);
    else feeds[name] = new ort.Tensor("float32", seeded(shape.reduce((a, b) => a * b, 1), 7), shape);
  }
  return feeds;
}

function firstFloat(out: ort.InferenceSession.OnnxValueMapType): Float32Array | null {
  for (const v of Object.values(out)) if (v instanceof ort.Tensor && v.type === "float32") return v.data as Float32Array;
  return null;
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;

const t0 = performance.now();
const session = await open(provider);
const loadMs = performance.now() - t0;
const cpu = provider === "cpu" ? session : await open("cpu");

const perShape: string[] = [];
let worstDiff = 0;
for (const shape of shapes) {
  const feeds = feedsFor(session, shape);
  const first0 = performance.now();
  const out = await session.run(feeds);
  const firstMs = performance.now() - first0;
  const times: number[] = [];
  for (let i = 0; i < runs; i++) {
    const s = performance.now();
    await session.run(feeds);
    times.push(performance.now() - s);
  }
  const ref = firstFloat(await cpu.run(feeds));
  const got = firstFloat(out);
  let diff = 0;
  let scale = 0;
  if (ref && got && ref.length === got.length) {
    for (let i = 0; i < ref.length; i++) {
      diff = Math.max(diff, Math.abs(ref[i]! - got[i]!));
      scale = Math.max(scale, Math.abs(ref[i]!));
    }
    worstDiff = Math.max(worstDiff, diff / (scale || 1));
  } else worstDiff = Number.NaN;
  perShape.push(`${shape.join("x")}: first ${firstMs.toFixed(0)} ms, warm ${median(times).toFixed(0)} ms`);
}
const name = modelPath.split(/[\\/]/).pop();
console.log(`${name} ${provider} t${threads} RTX ${rtxMemoryMiB()} MiB load ${loadMs.toFixed(0)} ms | ${perShape.join(" | ")} | max diff/scale ${worstDiff.toExponential(1)}`);
