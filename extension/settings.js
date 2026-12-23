const shortcutDefaults = { tapKey: "Alt", holdKey: "Alt", holdDelay: 350 };

// Keep the original display flags compatible with preferences saved by v1.0.
const defaults = {
  ...shortcutDefaults,
  japanese: false,
  bilingual: false,
  page: true,
  about: true,
  titles: true,
  comments: true,
  readme: true,
  releases: true,
  commits: true,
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
