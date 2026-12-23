// Assemble verified, data-only model files at build time. The installed extension
// never downloads code or models, and its service worker can only fetch from self.
import { createHash } from "node:crypto";
import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const englishOnly = process.argv.includes("--english");
// The checked-in extension is the installable English edition. Rebuild both
// variants independently, without overwriting or relying on the shipped files.
const output = join("dist", englishOnly ? "english" : "multilingual");
const shippedVendor = resolve("extension", "vendor");
await cp("extension", output, { recursive: true, filter: path => resolve(path) !== shippedVendor });
const vendor = join(output, "vendor");
await mkdir(vendor, { recursive: true });

const engine = "node_modules/@anylang/bergamot-wasm";
for (const suffix of ["js", "wasm"]) {
  await cp(join(engine, "build/bergamot-translator-worker." + suffix), join(vendor, "bergamot." + suffix));
}
await cp(join(engine, "LICENSE"), join(vendor, "LICENSE.txt"));
await cp(join(engine, "README.md"), join(vendor, "Bergamot.md"));

function verify(bytes, { size, sha256 }) {
  if (bytes.length !== size || createHash("sha256").update(bytes).digest("hex") !== sha256) {
    throw new Error("Model verification failed");
  }
}

const converter = "node_modules/chinese-conv";
for (const file of await readdir(join(converter, "dist"))) {
  if (file === "index.js" || /^char-.*\.js$/.test(file)) {
    await cp(join(converter, "dist", file), join(vendor, "chinese", file));
  }
}
for (const file of ["LICENSE", "LICENSE-tongwen-dict"]) {
  await cp(join(converter, file), join(vendor, "chinese", file + ".txt"));
}

const packs = englishOnly ? ["en"] : ["en", "zh", "ko", "fr", "de", "es", "pt"];
const models = {};
for (const source of packs) {
  const pair = source === "en" ? "en-ja" : source + "-en";
  const input = "node_modules/@langle/mt-" + pair;
  const { files, gemmPrecision } = JSON.parse(await readFile(join(input, "manifest.json"), "utf8"));
  const dir = join(vendor, source);
  await mkdir(dir, { recursive: true });
  await cp(join(input, "README.md"), join(dir, "SOURCE.md"));
  await cp(join(input, "LICENSE"), join(dir, "LICENSE.txt"));
  for (const [key, file] of Object.entries(files)) {
    const chunks = [];
    for (const part of file.parts) {
      const bytes = await readFile(join(input, part.path));
      verify(bytes, part);
      chunks.push(bytes);
    }
    const data = Buffer.concat(chunks);
    verify(data, file);
    await writeFile(join(dir, key + ".bin"), data);
  }
  models[source] = { gemmPrecision, vocab: files.vocab ? ["vocab"] : ["srcvocab", "trgvocab"] };
}
await writeFile(join(vendor, "models.json"), JSON.stringify(models));
await writeFile(join(vendor, "sources.js"), "const bundledSources = " + JSON.stringify(packs) + ";\n");
console.log("Built", output, "with verified models for", packs.join(", "));
