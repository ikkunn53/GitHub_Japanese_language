// Keep the original display flags compatible with preferences saved by v1.0.
const defaults = {
  japanese: false,
  bilingual: false,
  about: true,
  titles: true,
  comments: true,
  readme: true,
  releases: false,
  commits: false,
  paused: false,
  disabledRepos: [],
  source: "en",
  terms: "commit\nbranch\nmerge",
  cache: "session",
};

const languages = {
  en: "英語",
  zh: "中国語（簡体字）",
  "zh-Hant": "中国語（繁体字）",
  ko: "韓国語",
  fr: "フランス語",
  de: "ドイツ語",
  es: "スペイン語",
  pt: "ポルトガル語",
};

for (const code of Object.keys(languages)) {
  if (!bundledSources.includes(code.split("-")[0])) delete languages[code];
}

function displayMode(settings) {
  if (!settings.japanese) return "original";
  return settings.bilingual ? "bilingual" : "japanese";
}
