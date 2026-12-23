// Test doubles for Chrome-only APIs. The content scripts, DOM, observers and
// event listeners are real. No network, model download or GitHub account needed.
function installDoubles({ engineError = false, prefs = {}, session = {} } = {}) {
  function event() {
    const listeners = [];
    return {
      addListener(fn) { listeners.push(fn); },
      fire(...args) { return listeners.map(fn => fn(...args)).includes(true); },
    };
  }

  function storage(name, data) {
    return {
      getKeys: async () => Object.keys(data),
      async get(query) {
        if (!query) return { ...data };
        const keys = Array.isArray(query) ? query : Object.keys(query);
        return Object.fromEntries(keys.filter(k => k in data || k in query).map(k => [k, data[k] ?? query[k]]));
      },
      async remove(keys) {
        for (const key of keys) delete data[key];
      },
      async set(values) {
        const changes = {};
        for (const [key, newValue] of Object.entries(values)) {
          if (data[key] !== newValue) changes[key] = { oldValue: data[key], newValue };
        }
        Object.assign(data, values);
        chrome.storage.onChanged.fire(changes, name);
      },
    };
  }

  window.test = {
    prefs, session, menus: [], calls: [], engineError,
    click: (menuItemId) => chrome.contextMenus.onClicked.fire({ menuItemId }, { id: 1 }),
    send(type) {
      let result;
      chrome.runtime.onMessage.fire({ type }, {}, (value) => { result = value; });
      return result;
    },
    translate: async (text) => "訳：" + text,
  };

  Object.assign(window.chrome, {
    runtime: {
      onInstalled: event(),
      onMessage: event(),
      async sendMessage(message) {
        if (message.type === "translate") {
          test.pair = [message.source, "ja"];
          test.calls.push(message.text);
          if (test.engineError) return { error: "engine" };
          return { translated: await test.translate(message.text, message.source) };
        }
        return new Promise(resolve => {
          if (!chrome.runtime.onMessage.fire(message, { tab: { id: 1 } }, resolve)) resolve();
        });
      },
    },
    action: {
      async setBadgeBackgroundColor({ color }) { test.badgeColor = color; },
      async setBadgeText({ text }) { test.badge = text; },
    },
    contextMenus: {
      onClicked: event(),
      create: (entry) => test.menus.push(entry),
      removeAll: (done) => { test.menus = []; done(); },
    },
    storage: {
      onChanged: event(),
      local: storage("local", prefs),
      session: storage("session", session),
    },
    tabs: {
      query: async () => [{ id: 1 }],
      sendMessage: async (_, message) => test.send(message.type),
    },
  });

  Object.defineProperty(navigator, "clipboard", {
    value: { async writeText(text) { test.copied = text; } },
  });
  // Simulate browsers that do not expose the native browser translation API.
  Object.defineProperty(window, "Translator", { value: undefined });
}

module.exports = installDoubles;
