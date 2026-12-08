// Faster formula reading for pix2text-mfr, Paddle's formula reader.
// ppu-paddle-ocr 6.9.0 decodes without a key-value cache: every step runs the
// decoder over all tokens so far and over the encoder states again. This swaps
// in allahurodrigues/pix2text-mfr-int8-kv, a re-export of the same checkpoint
// with a decoder cache and int8 weights. On 315 OmniDocBench display formulas
// it read 320 CPU ms per formula against 4,838, at edit distance 0.1754
// against 0.1765 (bench/formula-speed.ts, bench/RESULTS.md).
//
// Debt: replaces the private `encoder` and `decode` of ppu-paddle-ocr 6.9.0's
// formula service; installFormulaDecoder throws if they are gone. A cached
// decoder upstream would clear this.
import * as ort from "onnxruntime-node";
import { modelPath, type ModelFile } from "./model-files.ts";

/** The private members of ppu-paddle-ocr 6.9.0's FormulaService that this uses. */
type FormulaInternals = {
  encoder: ort.InferenceSession;
  decode(hidden: ort.Tensor): Promise<FormulaReading>;
  tokenizer: { boundary: number; decode(ids: number[]): string };
};
type FormulaReading = { latex: string; confidence: number };

const REPO = "https://huggingface.co/allahurodrigues/pix2text-mfr-int8-kv/resolve/5898078734e94d1a83047245e43fe9c8d66ae202";
/** MIT; re-export of breezedeus/pix2text-mfr revision bea257ed, the checkpoint ppu-paddle-ocr ships. */
const INT8: Record<"encoder" | "firstStep" | "withPast", ModelFile> = {
  encoder: { url: `${REPO}/encoder_model_quantized.onnx`, sha256: "7a1a0b2152f4b2fc0ab86ca1de47224724e4198ba237f3d75650175427184d12" },
  firstStep: { url: `${REPO}/decoder_model_quantized.onnx`, sha256: "e13b85a47701d8a45754a92109eea0e064d167808f34b64e3ee4a58d672d106d" },
  withPast: { url: `${REPO}/decoder_with_past_model_quantized.onnx`, sha256: "8c872acc11d0d8dbb7a07f1da49942456c5cdd5c2fda90fdea2b56c7a35af8e1" },
};

/** ppu-paddle-ocr's cap on decoded tokens; a reading that reaches it is dropped there too. */
const MAX_TOKENS = 256;
const PRESENT = /^present\./;

/** The most likely token and its probability, from one row of logits (ppu-paddle-ocr's greedy rule). */
function pickToken(scores: Float32Array): { id: number; probability: number } {
  let id = 0;
  for (let i = 1; i < scores.length; i++) if (scores[i] > scores[id]) id = i;
  let sum = 0;
  for (const s of scores) sum += Math.exp(s - scores[id]);
  return { id, probability: 1 / sum };
}

const tokenTensor = (id: number) => new ort.Tensor("int64", BigInt64Array.of(BigInt(id)), [1, 1]);

function lastRow(logits: ort.Tensor): Float32Array {
  const data = logits.data as Float32Array;
  const classes = logits.dims[logits.dims.length - 1];
  return data.subarray(data.length - classes);
}

/** The entries of `feeds` that `session` takes as inputs. */
function inputsOf(session: ort.InferenceSession, feeds: Record<string, ort.Tensor>): Record<string, ort.Tensor> {
  const out: Record<string, ort.Tensor> = {};
  for (const n of session.inputNames) if (feeds[n]) out[n] = feeds[n];
  return out;
}

/**
 * Makes `formulas` (ppu-paddle-ocr's formula service) read with the int8
 * encoder, opened with `openEncoder`, and the cached decoder, in sessions made
 * with `session`. snow-ocr opens the encoder on the CPU; `openEncoder` lets
 * bench/formula-speed.ts compare providers (ENC_EP). Returns the function that releases those sessions.
 */
export async function installFormulaDecoder(
  formulas: unknown,
  session: ort.InferenceSession.SessionOptions,
  openEncoder: (file: string) => Promise<ort.InferenceSession>,
): Promise<() => Promise<void>> {
  const f = formulas as FormulaInternals;
  if (typeof f?.decode !== "function" || !f.encoder || typeof f.tokenizer?.decode !== "function") {
    throw new Error("ppu-paddle-ocr changed: the formula service's private decode, encoder or tokenizer is gone");
  }
  const [encoder, firstStep, withPast] = await Promise.all([
    modelPath(INT8.encoder).then(openEncoder),
    ...[INT8.firstStep, INT8.withPast].map(async (file) => ort.InferenceSession.create(await modelPath(file), session)),
  ]);
  const { boundary } = f.tokenizer;
  f.encoder = encoder;
  f.decode = async (hidden) => {
    // The first step reads the encoder states and returns the cache; later steps take one token and the cache.
    const cache: Record<string, ort.Tensor> = {};
    const ids = [boundary];
    let total = 0;
    while (ids.length <= MAX_TOKENS) {
      const token = tokenTensor(ids[ids.length - 1]);
      const out = ids.length === 1
        ? await firstStep.run(inputsOf(firstStep, { input_ids: token, encoder_hidden_states: hidden }))
        : await withPast.run(inputsOf(withPast, { input_ids: token, ...cache }));
      for (const [name, value] of Object.entries(out)) if (PRESENT.test(name)) cache[name.replace(PRESENT, "past_key_values.")] = value as ort.Tensor;
      const { id, probability } = pickToken(lastRow(out.logits as ort.Tensor));
      if (id === boundary) {
        const tokens = ids.slice(1);
        return { latex: f.tokenizer.decode(tokens), confidence: tokens.length > 0 ? total / tokens.length : 0 };
      }
      ids.push(id);
      total += probability;
    }
    return { latex: "", confidence: 0 };
  };
  return async () => {
    await Promise.all([encoder.release(), firstStep.release(), withPast.release()]);
  };
}
