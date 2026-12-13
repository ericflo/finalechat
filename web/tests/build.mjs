// Build in memory to check what survives a version-only deployment and
// what the service worker can install from the HTML without running JS.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { build } from "vite";

async function bundle(version, changeUI = false) {
  process.env.FINALECHAT_VERSION = version;
  const { output } = await build({
    logLevel: "error",
    build: { write: false },
    plugins: changeUI ? [{
      name: "fixture-ui-change",
      transform(code, id) {
        if (id.endsWith("/src/main.tsx")) return code + '\ndocument.title = "Fixture";';
      },
    }] : [],
  });
  const index = output.find(file => file.fileName === "index.html").source;
  assert.ok(index.includes(`name="finalechat-version" content="${encodeURIComponent(version)}"`));
  const hash = file => createHash("sha256").update(file.code ?? file.source).digest("hex");
  const assets = new Map();
  for (const file of output) {
    if (!/^assets\/.*\.(js|css)$/.test(file.fileName)) continue;
    assert.ok(index.includes(`"/${file.fileName}"`), `offline shell must include ${file.fileName}`);
    assets.set(file.fileName, hash(file));
  }
  return { assets, worker: hash(output.find(file => file.fileName === "sw.js")) };
}

test("a new release can reuse unchanged application assets and still update the service worker", async () => {
  const original = process.env.FINALECHAT_VERSION;
  try {
    const a = await bundle("alpha");
    const b = await bundle('beta + "preview"');
    assert.deepEqual(a.assets, b.assets);
    assert.notEqual(a.worker, b.worker);
    const ui = await bundle("gamma", true);
    assert.notDeepEqual(ui.assets, a.assets);
    for (const name of ["vendor", "client"]) {
      const file = Array.from(a.assets.keys()).find(path => path.startsWith("assets/" + name + "-"));
      assert.ok(file);
      assert.equal(ui.assets.get(file), a.assets.get(file));
    }
  } finally {
    if (original === undefined) delete process.env.FINALECHAT_VERSION;
    else process.env.FINALECHAT_VERSION = original;
  }
});
