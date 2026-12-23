async function translationKey(scope, text) {
  const bytes = new TextEncoder().encode(JSON.stringify([scope, text]));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
}

// Keep calls short enough for other tabs and the context menu to use the worker.
async function translateLocally(source, text, signal) {
  let result = "";
  for (let start = 0; start < text.length;) {
    signal.throwIfAborted();
    let end = Math.min(start + 600, text.length);
    if (end < text.length) {
      const space = text.lastIndexOf(" ", end);
      if (space > start + 300) end = space;
      if (text.charCodeAt(end - 1) >= 0xd800 && text.charCodeAt(end - 1) <= 0xdbff) end--;
    }
    const chunk = text.slice(start, end).trim();
    start = end;
    if (!chunk) continue;
    const response = await chrome.runtime.sendMessage({ type: "translate", source, text: chunk })
      .catch(() => null);
    signal.throwIfAborted();
    if (!response || response.error === "engine") throw new Error("engine");
    if (!response.translated?.trim()) throw new Error("empty");
    result += response.translated.trim();
  }
  return result;
}

function createSession(settings, repo, display, notify) {
  const rules = createTextRules(settings);
  const sourceLanguage = settings.source;
  const policy = settings.cache;
  const scope = ["bergamot-3", repo || location.pathname, sourceLanguage, settings.terms];
  const groups = new Map();
  const pending = new Set();
  const controller = new AbortController();
  let engineFailed = false, readmeDisabled = false;
  let stopped = false, working = false;

  function status() {
    let done = 0, failed = 0;
    for (const group of groups.values()) {
      if (group.result) done++;
      if (group.failed) failed++;
    }
    const total = groups.size;
    const state = engineFailed ? "error" : done + failed === total ? "ready" : "working";
    return { state, total, done, failed, readmeDisabled };
  }

  function apply(group, result) {
    group.result = result;
    for (const record of group.records) {
      record.translation = record.original.replace(group.source, () => result);
    }
    display.update(group);
  }

  async function run() {
    if (working || stopped || engineFailed || !pending.size) return;

    working = true;
    const writes = [];
    function flush() {
      if (!writes.length || stopped) return;
      const items = writes.splice(0);
      chrome.runtime.sendMessage({ type: "cache-put", policy, items }).catch(() => {});
    }
    // The live iterator includes comments that arrive during an earlier job.
    for (const group of pending) {
      pending.delete(group);
      let result;
      try {
        result = await rules.translate(text => translateLocally(sourceLanguage, text, controller.signal), group.source);
      } catch (error) {
        if (stopped) return;
        if (groups.get(group.source) !== group) continue;
        group.failed = true;
        if (error.message === "engine") {
          engineFailed = true;
          break;
        }
        continue;
      }
      if (stopped) return;
      if (groups.get(group.source) !== group) continue;
      apply(group, result);
      if (group.key) writes.push([group.key, result]);
      if (writes.length >= 32) flush();
    }
    flush();
    working = false;
    notify();
  }

  async function enqueue(fresh) {
    let hits;
    if (policy !== "off") {
      try {
        const ids = await Promise.all(fresh.map(group => translationKey(scope, group.source)));
        if (stopped) return;
        fresh.forEach((group, i) => { group.key = ids[i]; });
        hits = await chrome.runtime.sendMessage({ type: "cache-get", policy, ids });
      } catch {
        // A full or disabled cache must not prevent local translation.
      }
    }
    if (stopped) return;
    for (const group of fresh) {
      if (groups.get(group.source) !== group) continue;
      const result = hits?.[group.key];
      if (result) apply(group, result);
      else pending.add(group);
    }
    notify();
    run();
  }

  function scan() {
    const next = new Map();
    const fresh = [];
    for (const group of groups.values()) group.records = [];

    const readmes = readmeRoots();
    readmeDisabled = !settings.readme && readmes.length > 0;
    for (const [node, block] of collectTargets(settings, readmes, display.originalLabel)) {
      const old = display.record(node);
      const original = old?.displayed === node.nodeValue ? old.original : node.nodeValue;
      const source = original.trim();
      if (!rules.eligible(source)) continue;
      if (!groups.has(source)) {
        const group = { source, records: [] };
        groups.set(source, group);
        fresh.push(group);
      }
      const group = groups.get(source);
      const record = { node, block, original, displayed: node.nodeValue };
      if (group.result) record.translation = original.replace(source, () => group.result);
      group.records.push(record);
      next.set(node, record);
    }

    for (const [key, group] of groups) {
      if (group.records.length) continue;
      pending.delete(group);
      groups.delete(key);
    }
    if (!groups.size) engineFailed = false;
    display.replace(next);
    notify();
    if (fresh.length) enqueue(fresh);
  }

  return {
    scan, status,
    retry() {
      engineFailed = false;
      for (const group of groups.values()) {
        if (!group.failed) continue;
        group.failed = false;
        pending.add(group);
      }
      run();
    },
    stop() {
      stopped = true;
      controller.abort();
      pending.clear();
      groups.clear();
      display.replace(new Map());
    },
  };
}
