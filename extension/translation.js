async function translationKey(scope, text) {
  const bytes = new TextEncoder().encode(JSON.stringify([scope, text]));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
}

// A session belongs to one repository, source language and term list. Replacing
// it aborts outstanding work, including model creation and pending translations.
function createSession(settings, repo, display, notice, notify) {
  const rules = createTextRules(settings);
  const pair = { sourceLanguage: settings.source, targetLanguage: "ja" };
  const policy = settings.cache;
  const scope = [repo || location.pathname, pair.sourceLanguage, settings.terms];
  const groups = new Map();
  const pending = new Set();
  let state = "idle", progress = 0;
  let translator, controller, timer;
  let stopped = false, working = false;

  function status() {
    let done = 0, failed = 0;
    for (const group of groups.values()) {
      if (group.result) done++;
      if (group.failed) failed++;
    }
    const total = groups.size;
    return { state: total && done === total ? "ready" : state, progress, total, done, failed };
  }

  function setState(next) {
    if (stopped) return;
    state = next;
    notice(state, progress);
    notify();
  }

  async function prepare(fromClick = false) {
    if (stopped || translator || state === "loading" || state === "checking") return;
    if (!globalThis.Translator) return setState("unavailable");
    controller = new AbortController();
    function resetTimeout() {
      clearTimeout(timer);
      timer = setTimeout(() => controller.abort(), 120_000);
    }
    try {
      if (!fromClick) {
        setState("checking");
        const availability = await Translator.availability(pair);
        if (stopped) return;
        if (!pending.size) return setState("idle");
        if (availability === "unavailable") return setState("unavailable");
        if (availability !== "available") return setState("setup");
      }
      progress = 0;
      setState(fromClick ? "loading" : "checking");
      resetTimeout();
      translator = await Translator.create({
        ...pair,
        signal: controller.signal,
        monitor(monitor) {
          monitor.addEventListener("downloadprogress", event => {
            if (stopped || translator) return;
            resetTimeout();
            progress = Math.round(event.loaded * 100);
            notice(state, progress);
          });
        },
      });
    } catch (error) {
      setState(!fromClick && error.name === "NotAllowedError" ? "setup" : "error");
      return;
    } finally {
      clearTimeout(timer);
    }
    if (stopped) return;
    setState("ready");
    run();
  }

  function apply(group, result) {
    group.result = result;
    for (const record of group.records) {
      record.translation = record.original.replace(group.source, () => result);
    }
    display.update(group);
  }

  async function run() {
    if (working || stopped || !pending.size) return;
    if (!translator) {
      if (state === "idle") prepare();
      return;
    }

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
        result = await rules.translate(translator, group.source, controller.signal);
      } catch {
        group.failed = true;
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

    for (const [node, block] of collectTargets(settings)) {
      const old = display.record(node);
      const original = old?.displayed === node.data ? old.original : node.data;
      const source = original.trim();
      if (!rules.eligible(source)) continue;
      if (!groups.has(source)) {
        const group = { source, records: [] };
        groups.set(source, group);
        fresh.push(group);
      }
      const group = groups.get(source);
      const record = { node, block, original, displayed: node.data };
      if (group.result) record.translation = original.replace(source, () => group.result);
      group.records.push(record);
      next.set(node, record);
    }

    for (const [key, group] of groups) {
      if (group.records.length) continue;
      pending.delete(group);
      groups.delete(key);
    }
    display.replace(next);
    if (!pending.size && ["setup", "error"].includes(state)) setState("idle");
    notify();
    if (fresh.length) enqueue(fresh);
  }

  return {
    scan, prepare, status,
    retry() {
      for (const group of groups.values()) {
        if (!group.failed) continue;
        group.failed = false;
        pending.add(group);
      }
      run();
    },
    stop() {
      stopped = true;
      clearTimeout(timer);
      controller?.abort();
      pending.clear();
      groups.clear();
      notice("idle");
      display.replace(new Map());
    },
  };
}
