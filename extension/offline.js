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
  ["home", "ホーム"], ["dashboard", "ダッシュボード"], ["settings", "設定"],
  ["notifications", "通知"], ["search", "検索"], ["search or jump to...", "検索または移動…"],
  ["sign in", "ログイン"], ["sign out", "ログアウト"], ["sign up", "アカウント登録"],
  ["code", "コード"], ["projects", "プロジェクト"], ["actions", "Actions"],
  ["discussions", "ディスカッション"], ["insights", "分析"], ["security", "セキュリティ"],
  ["security and quality", "セキュリティと品質"], ["more", "その他"], ["overview", "概要"],
  ["about", "概要"], ["repositories", "リポジトリ"], ["repository", "リポジトリ"],
  ["public", "公開"], ["private", "非公開"], ["watch", "ウォッチ"], ["star", "スター"],
  ["stars", "スター"], ["watching", "ウォッチ中"], ["sponsor", "スポンサー"],
  ["starred", "スター済み"], ["unstar", "スターを外す"], ["search stars", "スターを検索"],
  ["recently starred", "最近スターを付けた順"], ["sort by: recently starred", "最近スターを付けた順"],
  ["recently active", "最近更新された順"], ["sort by: recently active", "最近更新された順"],
  ["most stars", "スターが多い順"], ["sort by: most stars", "スターが多い順"],
  ["follow", "フォロー"], ["followers", "フォロワー"], ["following", "フォロー中"],
  ["achievements", "実績"], ["organizations", "組織"], ["switch accounts", "アカウントを切り替える"],
  ["go to file", "ファイルに移動"], ["add file", "ファイルを追加"], ["view all files", "すべてのファイルを表示"],
  ["name", "名前"], ["releases", "リリース"], ["contributors", "コントリビューター"],
  ["languages", "使用言語"], ["activity", "アクティビティ"], ["tags", "タグ"],
  ["conversation", "会話"], ["checks", "チェック"], ["files changed", "変更されたファイル"],
  ["open", "オープン"], ["closed", "クローズ済み"], ["labels", "ラベル"],
  ["milestones", "マイルストーン"], ["assignees", "担当者"], ["reviewers", "レビュアー"],
  ["assigned to me", "自分の担当"], ["created by me", "自分が作成"], ["new", "新規"],
  ["save", "保存"], ["save changes", "変更を保存"], ["cancel", "キャンセル"],
  ["edit", "編集"], ["delete", "削除"], ["copy link", "リンクをコピー"],
  ["close", "閉じる"], ["next", "次へ"], ["previous", "前へ"], ["comment", "コメント"],
  ["write", "入力"], ["preview", "プレビュー"], ["learn more", "詳しく見る"],
  ["items", "項目"], ["as", "として"], ["from", "から"], ["to", "へ"],
  ["contributing", "貢献方法"], ["changelog", "変更履歴"], ["pricing", "料金"],
  ["no one assigned", "担当者なし"], ["review changes", "変更をレビュー"],
  ["add a comment", "コメントを追加"], ["leave a comment", "コメントを入力"],
  ["search or jump to…", "検索または移動…"], ["view profile", "プロフィールを表示"],
  ["new {1}", "新規 {1}"], ["close {1}", "{1} を閉じる"], ["open {1}", "{1} を開く"],
  ["last {1} message", "最新の {1} メッセージ"], ["last {1} date", "最新の {1} 日時"],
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
