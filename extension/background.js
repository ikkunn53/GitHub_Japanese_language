chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    for (const [id, title] of [
      ["start", "翻訳を開始（日本語）"],
      ["stop", "翻訳を停止（原文に戻す）"],
      ["bilingual", "原文と日本語を併記"],
      ["copy", "原文をコピー"],
    ]) {
      chrome.contextMenus.create({
        id, title,
        contexts: ["page", "link", "selection", "image", "editable"],
        documentUrlPatterns: ["https://github.com/*"],
      });
    }
  });
});

// Switching the display never calls the translation engine.
chrome.contextMenus.onClicked.addListener(({ menuItemId }, tab) => {
  if (menuItemId === "copy") {
    chrome.tabs.sendMessage(tab.id, { type: "copy-original" }).catch(() => {});
  } else if (menuItemId === "stop") {
    chrome.storage.local.set({ japanese: false });
  } else if (menuItemId === "start" || menuItemId === "bilingual") {
    chrome.storage.local.set({ japanese: true, bilingual: menuItemId === "bilingual" });
  }
});

const badges = {
  ready: ["✓", "#087457"],
  busy: ["…", "#406a84"],
  attention: ["!", "#a8530c"],
  paused: ["OFF", "#657371"],
  empty: ["", "#657371"],
};

async function updateBadge(tabId, state) {
  const [text, color] = badges[state];
  await chrome.action.setBadgeBackgroundColor({ tabId, color });
  await chrome.action.setBadgeText({ tabId, text });
}

// Session storage stays accessible only to extension pages and this worker.
// Only digests and translations are cached, never the original document.
const prefix = "translation:";
const cacheLimit = 800;

async function cacheKeys(area) {
  return (await area.getKeys()).filter(key => key.startsWith(prefix));
}

async function handleCache(message) {
  if (message.type === "cache-clear") {
    for (const area of [chrome.storage.session, chrome.storage.local]) {
      await area.remove(await cacheKeys(area));
    }
    return true;
  }

  const { cache } = await chrome.storage.local.get({ cache: "session" });
  if (cache === "off" || cache !== message.policy) return {};
  const area = cache === "local" ? chrome.storage.local : chrome.storage.session;
  if (message.type === "cache-get") {
    const hits = await area.get(message.ids.map(id => prefix + id));
    return Object.fromEntries(Object.entries(hits).map(([key, entry]) =>
      [key.slice(prefix.length), entry.text]));
  }

  const entries = {};
  for (const [id, text] of message.items) {
    if (text.length <= 1500) entries[prefix + id] = { text, time: Date.now() };
  }
  const keys = await cacheKeys(area);
  const excess = keys.length + Object.keys(entries).length - cacheLimit;
  if (excess > 0) {
    const current = await area.get(keys);
    const oldest = keys.sort((a, b) => current[a].time - current[b].time).slice(0, excess);
    await area.remove(oldest);
  }
  await area.set(entries);
  return true;
}

// Serialize writes from different tabs and keep Clear ordered with writes.
let cacheQueue = Promise.resolve();
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message.type === "badge" && sender.tab) {
    updateBadge(sender.tab.id, message.state).catch(() => {});
  } else if (["cache-get", "cache-put", "cache-clear"].includes(message.type)) {
    cacheQueue = cacheQueue.then(() => handleCache(message)).catch(() => null);
    cacheQueue.then(respond);
    return true;
  }
});
