import "./background.js";
import { translateOffline } from "./offline.js";

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message.type !== "translate" || sender.id !== chrome.runtime.id ||
      !sender.url?.startsWith("https://github.com/")) return;
  const { source, text } = message;
  if (!["en", "zh", "zh-Hant", "ko", "fr", "de", "es", "pt"].includes(source) ||
      typeof text !== "string" || !text.trim() || text.length > 2048) {
    respond({ error: "input" });
    return;
  }
  translateOffline(source, text).then(
    translated => respond({ translated }),
    () => respond({ error: "engine" }),
  );
  return true;
});
