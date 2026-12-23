import createBergamot from "./vendor/bergamot.js";
import { sify } from "./vendor/chinese/index.js";

// Use only extension resources. GitHub tabs share one engine in the MV3 worker.
async function resource(path) {
  const response = await fetch(new URL("vendor/" + path, import.meta.url));
  if (!response.ok) throw new Error("Missing model resource: " + path);
  return response;
}

async function loadModel(engine, name, { gemmPrecision, vocab }) {
  async function read(file) {
    const response = await resource(name + "/" + file + ".bin");
    return new Uint8Array(await response.arrayBuffer());
  }
  function allocate(data, alignment) {
    const buffer = new engine.AlignedMemory(data.byteLength, alignment);
    buffer.getByteArrayView().set(data);
    return buffer;
  }

  const [weights, shortlist, ...tokens] = await Promise.all(["model", "lex", ...vocab].map(read));
  const vocabs = new engine.AlignedMemoryList();
  for (const data of tokens) vocabs.push_back(allocate(data, 64));
  const config = `beam-size: 1
normalize: 1.0
word-penalty: 0
cpu-threads: 0
gemm-precision: ${gemmPrecision}
skip-cost: true
alignment: soft
quiet: true
quiet-translation: true
max-length-break: 128
mini-batch-words: 1024
workspace: 128
max-length-factor: 2.0
`;
  // TranslationModel takes ownership of the aligned buffers.
  try {
    return new engine.TranslationModel(config, allocate(weights, 256), allocate(shortlist, 64), vocabs, null);
  } finally {
    vocabs.delete();
  }
}

async function initialize() {
  const models = await (await resource("models.json")).json();
  const wasmBinary = await (await resource("bergamot.wasm")).arrayBuffer();
  const engine = await createBergamot({ wasmBinary });
  const japanese = await loadModel(engine, "en", models.en);
  const service = new engine.BlockingService({ cacheSize: 0 });
  let pivot, language;

  return async (source, text) => {
    // Keep at most one additional source-to-English model resident.
    if (language !== source) {
      pivot?.delete();
      pivot = null;
      language = null;
      if (source !== "en") pivot = await loadModel(engine, source, models[source]);
      language = source;
    }
    const input = new engine.VectorString();
    const options = new engine.VectorResponseOptions();
    let result, first;
    try {
      input.push_back(text);
      options.push_back({ alignment: false, html: false, qualityScores: false });
      result = pivot
        ? service.translateViaPivoting(pivot, japanese, input, options)
        : service.translate(japanese, input, options);
      first = result.get(0);
      return first.getTranslatedText();
    } finally {
      first?.delete();
      result?.delete();
      options.delete();
      input.delete();
    }
  };
}

let translate;
let queue = Promise.resolve();

// Standalone labels in software documentation have no sentence context. For
// example, "free storage" in a requirements table refers to available space.
const labels = new Map([
  ["requirement", "要件"], ["requirements", "要件"], ["prerequisites", "前提条件"],
  ["system", "システム"], ["memory", "メモリ"], ["free storage", "空き容量"],
  ["device", "デバイス"], ["hardware", "ハードウェア"], ["platform", "プラットフォーム"],
  ["legal", "法的事項"], ["getting started", "はじめに"], ["usage", "使い方"],
  ["dependencies", "依存関係"], ["steps to reproduce", "再現手順"],
  ["expected behavior", "期待する動作"], ["actual behavior", "実際の動作"],
]);

// Serialize access so a language switch cannot free a model another tab is using.
export function translateOffline(source, text) {
  const job = queue.then(async () => {
    // Markdown soft line breaks can otherwise be mistaken for sentence breaks.
    const phrase = text.replace(/\s+/gu, " ").trim();
    if (source === "en") {
      const label = labels.get(phrase.toLowerCase());
      if (label) return label;
      if (/^[\w.+-]+ v?\d+(?:\.\d+){1,3}$/i.test(phrase)) return text;
    }
    translate ??= await initialize();
    const lang = source === "zh-Hant" ? "zh" : source;
    const input = source === "zh-Hant" ? sify(phrase) : phrase;
    const output = await translate(lang, input);
    if (output.trim() || input.length > 80) return output;
    // Inline code or links can leave a connector alone in a text node. Give
    // the engine context on both sides if it dropped the fragment entirely.
    const fragment = await translate(lang, "... " + input + " ...");
    return fragment.replace(/^[.…\s]+|[.…\s]+$/gu, "");
  });
  queue = job.catch(() => { translate = null; });
  return job;
}
