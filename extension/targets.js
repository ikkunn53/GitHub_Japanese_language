// GitHub uses different markup for its React views and older server-rendered pages.
// Keep this an allowlist. In particular, .markdown-body alone also matches READMEs,
// commit messages and previews of text the user is still writing.
const areas = {
  about: [
    '[itemprop="description"]',
    '[data-testid="repository-description"]',
    '[class*="sidebarSection"] p[class*="description"]',
    'main :is(aside, .Layout-sidebar, [data-component="SplitPageLayout.Pane"]) h2 + p',
    '.BorderGrid-cell > p.f4',
    '.repo-list-description',
  ],
  titles: [
    '.js-issue-title',
    '[data-testid="issue-title"]',
    '[data-testid="pull-request-title"]',
    'h1 .markdown-title',
    ':is(h1, h2) [class*="markdownTitle_"]',
    'a[data-testid="issue-listitem-title-link"]',
    'a[data-testid="listitem-title-link"][href*="/pull/"]',
    'a[data-testid="listitem-title-link"][href*="/issues/"]',
    '[class*="PinnedIssueContainer_"] a[href*="/issues/"]',
    'a[id^="issue_"][id$="_link"]',
    'a.discussion-title',
    'a.markdown-title[href*="/discussions/"]',
  ],
  readme: [
    ':is(#readme, [data-testid="readme"]).markdown-body',
    ':is(#readme, [data-testid="readme"]) .markdown-body',
    'article.markdown-body.entry-content',
    'article.markdown-body[itemprop="text"]',
    'main article.markdown-body',
  ],
  releases: [
    'section[id^="release-"] .markdown-body',
    'section[id^="release-"] .Box-body a.Link--primary[href*="/releases/tag/"]',
    '.Box-body:has([data-test-selector="body-content"]) h1',
    '.Box-body > .markdown-body[data-test-selector="body-content"]',
    ".release-body .markdown-body",
  ],
  commits: [
    '[data-testid="commit-row-item"] :is(h3,h4) a[href*="/commit/"]',
    '[data-testid="latest-commit-details"] a[href*="/commit/"]',
    '[class*="commitMessageContainer_"] .ws-pre-wrap',
    '[class*="commitMessageText_"] .markdown-body',
    ".commit-title", ".commit-desc", ".commit-message", ".extended-commit-description-container",
  ],
  comments: [
    '.comment-body',
    '.js-comment-body',
    '.react-issue-body .markdown-body',
    '.react-issue-comment .markdown-body',
    '.review-comment .markdown-body',
    '[data-testid="issue-body-viewer"] .markdown-body',
    '[data-testid="issue-body"] .markdown-body',
    '[data-testid^="comment-viewer-outer-box"] .markdown-body',
    '[data-testid="comment-body"]',
    '[data-testid="review-comment-body"]',
  ],
};

const allRoots = Object.values(areas).flat().join(",");
const excluded = [
  "[data-ghjp-line]", "pre", "code", "kbd", "samp", "tt", "var", "math", "mjx-container",
  "svg", "script", "style", "template", "textarea", "input", "select", "button",
  '[contenteditable]:not([contenteditable="false"])', '[role="textbox"]',
  '[translate="no"]', '[aria-hidden="true"]', ".sr-only", ".notranslate",
  ".js-preview-body", ".js-write-bucket", ".highlight", ".blob-code",
  ".blob-num", ".user-mention", ".team-mention", ".issue-link", ".commit-link",
  ".anchor", ".gh-header-number", ".markdown-alert-title", "relative-time",
  '[class*="MarkdownViewerHelpText_"]',
].join(",");

const blockSelector = "p,li,dt,dd,h1,h2,h3,h4,h5,h6,th,td,div,blockquote,summary,section";

// README, Contributing and License can all use the same article element.
function readmeRoots() {
  const [, , , route] = location.pathname.split("/");
  if (route === "blob" && !/\/readme(?:\.[^/]*)?\/?$/i.test(location.pathname)) return [];
  if (route && !["blob", "tree"].includes(route)) return [];
  // Some versions of the overview omit the active marker on the default tab.
  const selected = document.querySelector(
    '[data-telemetry-action^="repo.overview.view_"]:is([aria-current="page"], [aria-selected="true"])'
  );
  if (selected && selected.dataset.telemetryAction !== "repo.overview.view_readme") return [];
  return document.querySelectorAll(areas.readme.join(","));
}

function collectTargets(settings, readmes = readmeRoots()) {
  const targets = new Map();
  for (const [name, selectors] of Object.entries(areas)) {
    if (!settings[name]) continue;
    const roots = name === "readme" ? readmes : document.querySelectorAll(selectors.join(","));
    for (const root of roots) {
      if (name === "about" && root.closest(".markdown-body, .comment-body")) continue;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node; (node = walker.nextNode());) {
        if (!node.data.trim() || node.parentElement.closest(excluded)) continue;
        // A single line in bilingual mode should include all inline links and code.
        const block = node.parentElement.closest(blockSelector);
        targets.set(node, block && root.contains(block) ? block : root);
      }
    }
  }
  return targets;
}

// Protect references that are sometimes plain text rather than separate GitHub elements.
const references = [
  /(?:https?:\/\/|www\.)\S+/,                 // URL
  /\b[\w.+-]+@[\w.-]+\.[a-z]+/,              // Email
  /@[\w-]+(?:\/[\w-]+)?/,                    // User or team
  /(?:\b[\w.-]+\/[\w.-]+)?#\d+/,             // Issue or PR
  /\b[0-9a-f]{7,40}\b/,                      // Commit
  /\b[\w.-]+(?:\/[\w.-]+)+\b/,               // Path or repository
];

function createTextRules(settings) {
  // Escape literal terms, preferring long matches such as "git commit" over "git".
  const terms = settings.terms.split(/[\n,、]/).map(s => s.trim()).filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map(term => term.replace(/[.*+?^$()|[\]{}\\]/g, "\\$&"));
  const patterns = references.map(pattern => pattern.source);
  if (terms.length) patterns.push("(?<![\\w])(?:" + terms.join("|") + ")(?![\\w])");
  const protectedText = new RegExp("(" + patterns.join("|") + ")", "gi");

  function prose(text) {
    if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text)) return false;
    if (settings.source.startsWith("zh")) return /\p{Script=Han}/u.test(text);
    if (settings.source === "ko") return /\p{Script=Hangul}/u.test(text);
    return /\p{Script=Latin}{2}/u.test(text) && !/[\p{Script=Han}\p{Script=Hangul}]/u.test(text);
  }

  return {
    eligible(text) {
      return prose(text) && prose(text.replace(protectedText, " "));
    },
    async translate(translatePart, text) {
      const parts = text.split(protectedText);
      for (let i = 0; i < parts.length; i += 2) {
        if (!prose(parts[i])) continue;
        const original = parts[i].trim();
        const result = (await translatePart(original)).trim();
        if (!result) throw new Error("Empty translation");
        parts[i] = parts[i].replace(original, () => result);
      }
      return parts.join("");
    },
  };
}
