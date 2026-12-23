// GitHub uses different markup for its React views and older server-rendered pages.
// Named scopes take precedence over the catch-all for the rest of the page.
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
  "svg", "script", "style", "template", "textarea", "input", "select", "noscript", "iframe",
  '[contenteditable]:not([contenteditable="false"])', '[role="textbox"]', '[role="searchbox"]',
  '[translate="no"]', '[aria-hidden="true"]', "[hidden]", ".sr-only", ".visually-hidden", ".notranslate",
  ".js-preview-body", ".js-write-bucket", ".highlight", ".blob-code",
  ".blob-num", ".user-mention", ".team-mention", ".issue-link", ".commit-link",
  ".anchor", ".gh-header-number", ".markdown-alert-title", "relative-time",
  ".monaco-editor", ".cm-editor", ".CodeMirror", ".ace_editor", ".react-code-text",
  "[data-code-marker]", '[data-testid="code-cell"]', '[class*="diff-text-inner"]',
  ".author", ".commit-author", ".vcard-names", ".LabelName", ".IssueLabel",
  '[class*="authorLoginLink"]', '[class*="AuthorName"]', '[data-testid="actor-link"]',
  '[data-testid="avatar-link"]', '[class*="Token-IssueLabel"]', '[class*="websiteLink"]',
  '[data-hovercard-type="user"]', '[data-hovercard-type="organization"]',
  '[data-hovercard-type="repository"]', '[data-testid="repo-name-link"]',
  '[itemprop="author"]', '[itemprop="programmingLanguage"]', '[class*="contextCrumb"]',
  '.branch-name', '[class*="branchName"]', '.ref-selector-button-text-container',
  '[class*="RefSelectorText"]', '[data-testid="ref-selector-button-text"]',
  '.react-directory-filename-column', '.react-directory-truncate', '.Truncate-text[data-path]',
  'a[href^="/topics/"]', '.topic-tag', '.commit-ref', '.sha', '.blob-path',
  '[class*="MarkdownViewerHelpText_"]',
].join(",");

const blockSelector = "p,li,dt,dd,h1,h2,h3,h4,h5,h6,th,td,div,blockquote,summary,section";
const pageBlock = blockSelector + ',a,button,label,nav,[role="button"],[role="menuitem"],[role="tab"]';
const fieldHints = 'input[placeholder]:not([type=hidden]),textarea[placeholder],button[title],[role=button][title]';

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

// Plain profile, repository and file links often have no identifying class.
// Keep their names intact while allowing labels such as "View all files".
function isNameLink(link) {
  if (link.tagName !== "A" || !link.hasAttribute("href")) return false;
  const path = link.pathname.split("/").filter(Boolean);
  if (!path.length) return false;
  const label = link.textContent.trim();
  if (path.length <= 2 && !/^(settings|marketplace|orgs|users|features|topics|explore|notifications|dashboard|projects|issues|pulls|security|pricing)$/i.test(path[0])) {
    return label === path.at(-1) || label === path.join("/");
  }
  if (path[2] !== "blob" && path[2] !== "tree") return false;
  try { return label === decodeURIComponent(path.at(-1)); } catch { return false; }
}

function collectTargets(settings, readmes = readmeRoots()) {
  const targets = new Map();
  const covered = new Set();
  for (const [name, selectors] of Object.entries(areas)) {
    if (!settings[name] && !settings.page) continue;
    const roots = name === "readme" ? readmes : document.querySelectorAll(selectors.join(","));
    for (const root of roots) {
      if (name === "about" && root.closest(".markdown-body, .comment-body")) continue;
      covered.add(root);
      if (!settings[name]) continue;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let node; (node = walker.nextNode());) {
        if (!node.data.trim() || node.parentElement.closest(excluded)) continue;
        if (!settings.page && node.parentElement.closest("button")) continue;
        const link = node.parentElement.closest("a");
        if (link && isNameLink(link)) continue;
        // A single line in bilingual mode should include all inline links and code.
        const block = node.parentElement.closest(blockSelector);
        targets.set(node, block && root.contains(block) ? block : root);
      }
    }
  }
  if (!settings.page || !document.body) return targets;

  // Prune code, editors and entire named scopes (even disabled ones) before
  // walking the rest of GitHub, including dialogs and menus outside <main>.
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (node.nodeType === Node.TEXT_NODE) return NodeFilter.FILTER_ACCEPT;
      if (covered.has(node)) return NodeFilter.FILTER_REJECT;
      // Only static hints, never form values or editable contents. Attribute
      // nodes share the same nodeValue/restore logic as visible text nodes.
      if (node.matches(fieldHints) && !node.matches('[hidden],[aria-hidden=true],[translate=no],.notranslate')) {
        const attr = node.getAttributeNode(node.matches("input,textarea") ? "placeholder" : "title");
        if (attr?.value.trim()) targets.set(attr, node);
      }
      if (node.matches(excluded) || isNameLink(node)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_SKIP;
    },
  });
  for (let node; (node = walker.nextNode());) {
    if (!node.data.trim()) continue;
    const parent = node.parentElement;
    targets.set(node, parent.closest(pageBlock) || parent);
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
  /\b[\w.-]+\.(?:js|ts|jsx|tsx|json|md|txt|yml|yaml|html|css|py|rs|go|sh|java|cpp|rb|toml|xml|lock)\b/,
];

const technicalTerms = /\b(?:issues?|pull\s+requests?|PRs?|GitHub(?: Actions)?|Git|forks?|commits|branches|rebase|diffs?|README|APIs?|SSH|HTTPS?|CI\/CD|Copilot|Codespaces)\b/;

function createTextRules(settings) {
  // Escape literal terms, preferring long matches such as "git commit" over "git".
  const terms = settings.terms.split(/[\n,、]/).map(s => s.trim()).filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map(term => term.replace(/[.*+?^$()|[\]{}\\]/g, "\\$&"));
  const patterns = references.map(pattern => pattern.source);
  if (terms.length) patterns.push("(?<![\\w])(?:" + terms.join("|") + ")(?![\\w])");
  patterns.push(technicalTerms.source);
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
      // Keep the sentence together so Japanese word order can change. Restore
      // the protected strings only if the model returned each marker once.
      if (parts.length > 1 && !/[{}]/.test(text)) {
        const masked = parts.map((part, i) => i % 2 ? "{" + i + "}" : part).join("");
        if (masked.length <= 600) {
          let translated = "";
          try {
            translated = await translatePart(masked);
          } catch (error) {
            if (error.message !== "empty") throw error;
          }
          const expected = masked.match(/\{\d+\}/g);
          const markers = translated.match(/\{\d+\}/g) ?? [];
          if (markers.length === expected.length && expected.every(marker => markers.includes(marker))) {
            return translated.replace(/\{(\d+)\}/g, (_, i) => parts[i]).trim();
          }
        }
      }
      // Long text, literal braces or damaged markers require separate fragments.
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
