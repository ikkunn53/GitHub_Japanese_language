(() => {
  let settings, session, repo, scanTimer, lastBadge;
  const display = createDisplay(() => {
    if (session) chrome.storage.local.set({ japanese: !settings.japanese });
  });

  function repository() {
    const [owner, name] = location.pathname.toLowerCase().split("/").slice(1);
    if (!owner || !name || !/^[\w.-]+$/.test(name)) return null;
    if (["orgs", "users", "settings", "search", "topics", "marketplace", "features",
         "enterprise", "notifications", "sponsors", "collections", "login", "explore",
         "issues", "pulls", "codespaces", "account", "apps"].includes(owner)) return null;
    return owner + "/" + name;
  }

  function status() {
    const currentRepo = settings?.paused ? repository() : repo;
    const disabled = Boolean(currentRepo && settings?.disabledRepos.includes(currentRepo));
    const info = session?.status() ?? {
      state: settings?.paused ? "paused" : disabled ? "excluded" : "idle",
      done: 0, failed: 0, total: 0,
    };
    return { ...info, repo: currentRepo, disabled };
  }

  function notify() {
    const { state, total, done, failed } = status();
    let badge = "empty";
    if (state === "paused" || state === "excluded") badge = "paused";
    else if (total && (failed || state === "error")) badge = "attention";
    else if (total) badge = done === total ? "ready" : "busy";
    if (lastBadge === badge) return;
    lastBadge = badge;
    chrome.runtime.sendMessage({ type: "badge", state: badge }).catch(() => {});
  }

  function isRelevant(change) {
    const { target } = change;
    if (change.type === "characterData") {
      if (display.record(target)?.displayed === target.data) return false;
      return settings.page ? !target.parentElement?.closest(excluded) : target.parentElement?.closest(allRoots);
    }
    if (change.type === "attributes") {
      if (change.attributeName === "placeholder" || change.attributeName === "title") {
        const attr = target.getAttributeNode(change.attributeName);
        return settings.page && (!attr || display.record(attr)?.displayed !== attr.value);
      }
      if (change.attributeName === "class") return target.matches("article, .markdown-body, #readme, p[class*=description]");
      if (change.attributeName === "aria-current" || change.attributeName === "aria-selected") {
        return target.matches('[data-telemetry-action^="repo.overview.view_"]');
      }
      return settings.page || change.attributeName === "data-testid" || target.closest(allRoots) || target.querySelector(allRoots);
    }
    if (target.closest("[data-ghjp-line]")) return false;
    const changed = [...change.addedNodes, ...change.removedNodes];
    if (changed.every(node => node.hasAttribute?.("data-ghjp-line"))) return false;
    if (settings.page) return !target.closest(excluded) && changed.some(node =>
      node.textContent?.trim() || node.matches?.(fieldHints) || node.querySelector?.(fieldHints));
    if (target.closest(allRoots)) return true;
    return changed.some(node => node.nodeType === Node.ELEMENT_NODE &&
      (node.matches(allRoots) || node.querySelector(allRoots)));
  }

  function scheduleScan() {
    if (!settings || settings.paused || scanTimer !== undefined) return;
    scanTimer = setTimeout(() => {
      scanTimer = undefined;
      if (repo !== repository()) restart();
      else session?.scan();
    }, 60);
  }

  const observer = new MutationObserver(changes => {
    if (repo !== repository() || changes.some(isRelevant)) scheduleScan();
  });

  function restart() {
    observer.disconnect();
    clearTimeout(scanTimer);
    scanTimer = undefined;
    session?.stop();
    session = null;
    repo = repository();
    if (settings.paused || settings.disabledRepos.includes(repo)) {
      display.show("original");
      notify();
      return;
    }
    display.show(displayMode(settings));
    session = createSession(settings, repo, display, notify);
    observer.observe(document.documentElement, {
      subtree: true, childList: true, characterData: true,
      attributes: true, attributeFilter: [
        "contenteditable", "translate", "data-testid", "class", "itemprop", "href", "alt",
        "aria-hidden", "aria-selected", "aria-current", "hidden", "role", "placeholder", "title",
      ],
    });
    session.scan();
  }

  chrome.runtime.onMessage.addListener(({ type }, sender, respond) => {
    if (type === "copy-original") display.copy();
    else if (type === "retry") session?.retry();
    else if (type !== "status") return;
    respond(status());
  });

  chrome.storage.local.get(defaults).then(initial => {
    settings = initial;
    display.configureShortcuts(settings);
    if (!Object.hasOwn(languages, settings.source)) settings.source = "en";
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      const keys = Object.keys(changes).filter(key => Object.hasOwn(defaults, key));
      for (const key of keys) settings[key] = changes[key].newValue ?? defaults[key];
      if (keys.some(key => Object.hasOwn(shortcutDefaults, key))) display.configureShortcuts(settings);
      if (!Object.hasOwn(languages, settings.source)) settings.source = "en";
      const repoChanged = changes.disabledRepos &&
        (changes.disabledRepos.oldValue ?? []).includes(repo) !== settings.disabledRepos.includes(repo);
      if (repoChanged || keys.some(key => ["paused", "source", "terms", "cache"].includes(key))) {
        restart();
        return;
      }
      if (!session) return;
      if (changes.japanese || changes.bilingual) display.show(displayMode(settings));
      if (changes.page || keys.some(key => key in areas)) scheduleScan();
    });

    document.addEventListener("turbo:before-cache", () => display.show("original"));
    document.addEventListener("turbo:load", () => {
      if (session) display.show(displayMode(settings));
      scheduleScan();
    });
    window.navigation?.addEventListener("currententrychange", scheduleScan);
    window.addEventListener("popstate", scheduleScan);
    restart();
  });
})();
