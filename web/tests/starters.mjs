// How multiple connected hosts are named and chosen on /new. Runs under plain
// Node via type stripping:
//
//   node --test tests/starters.mjs
//
// from web/.
import { describe, it } from "node:test";
import assert from "node:assert/strict";

const { starterQualifier, starterDisplayName, pickDefaultStarter, pickableStarters, listedOnline, loadStarters, createStarterStore, starterCacheKey } = await import("../src/lib/starters.ts");

const mk = (id, label, name, online = true, provider = "eagent") => ({
  resource: { id, label },
  connector: { id: `c-${id}`, name, provider },
  online,
});

describe("starter display names", () => {
  it("extracts the host qualifier from standard eagent connector names", () => {
    assert.equal(starterQualifier("eagent · llmbox · Development", "eagent", "Development"), "llmbox");
    assert.equal(starterQualifier("eagent · macbook · eagent", "eagent", "eagent"), "macbook");
    assert.equal(starterDisplayName(mk("1", "Development", "eagent · llmbox · Development")), "llmbox · Development");
    assert.equal(starterDisplayName(mk("2", "eagent", "eagent · macbook · eagent")), "macbook · eagent");
  });

  it("avoids redundancy when the connector name adds nothing beyond provider and label", () => {
    assert.equal(starterQualifier("eagent · relay commands", "eagent", "Relay commands"), "");
    assert.equal(starterDisplayName(mk("1", "Relay commands", "eagent · relay commands")), "Relay commands");
    assert.equal(starterDisplayName(mk("2", "Development", "eagent")), "Development");
  });

  it("handles custom connector names and non-eagent providers", () => {
    assert.equal(starterQualifier("Claude Code · studio · app", "claude-code", "app"), "studio");
    assert.equal(starterDisplayName(mk("1", "app", "Claude Code · studio · app", true, "claude-code")), "studio · app");
    assert.equal(starterDisplayName(mk("2", "eagent", "MacBook Pro")), "MacBook Pro · eagent");
  });
});

describe("default starter selection", () => {
  const a = mk("a", "Development", "eagent · llmbox · Development", true);
  const b = mk("b", "Development", "eagent · macbook · Development", true);
  const off = mk("off", "Development", "eagent · oldbox · Development", false);

  it("prefers the remembered starter when it is online", () => {
    assert.equal(pickDefaultStarter([a, b], "b"), b);
  });

  it("falls back to an online starter when the remembered one is offline", () => {
    assert.equal(pickDefaultStarter([off, b], "off"), b);
  });

  it("falls back to the remembered or first starter when all are offline", () => {
    const off2 = mk("off2", "Development", "eagent · other · Development", false);
    assert.equal(pickDefaultStarter([off, off2], "off2"), off2);
    assert.equal(pickDefaultStarter([off, off2], null), off);
  });
});

describe("pickable starters", () => {
  const a = mk("a", "Development", "eagent · llmbox · Development", true);
  const b = mk("b", "Development", "eagent · macbook · Development", true);
  const stale = mk("stale", "Old", "eagent · oldbox · Old", false);

  it("hides unrelated offline connectors and puts online starters first", () => {
    assert.deepEqual(pickableStarters([stale, a, b], "a"), [a, b]);
    assert.deepEqual(pickableStarters([stale, a], "a"), [a]);
  });

  it("keeps the currently viewed starter even if it went offline", () => {
    assert.deepEqual(pickableStarters([stale, a], "stale"), [a, stale]);
  });
});

// ---------------------------------------------------------------------------
// Reading the account's starters.

const start = { operation: "session.start" };
const res = (id, actions = [start]) => ({ id, label: id, descriptor: { actions } });
const conn = (id, extra = {}) => ({ id, name: `eagent · box · ${id}`, provider: "eagent", state: "active", online: false, last_seen_at: null, ...extra });
const httpError = (status) => Object.assign(new Error(`HTTP ${status}`), { status });

/** A server holding `connectors`, each with `resources[id]`; counts every
 * read, and `hold` keeps connector reads open until released. */
function fakeSource(connectors, resources, { fail = {}, hold = false } = {}) {
  const reads = { list: 0, connector: [], resource: [], open: 0, most: 0 };
  let release = () => {};
  const gate = hold ? new Promise((r) => (release = r)) : Promise.resolve();
  const byResource = (id) => connectors.find((c) => (resources[c.id] ?? []).some((r) => r.id === id));
  return {
    reads,
    release: () => release(),
    connectors: async () => {
      reads.list++;
      if (fail.list) throw fail.list;
      return { connectors };
    },
    connector: async (id) => {
      reads.connector.push(id);
      reads.most = Math.max(reads.most, ++reads.open);
      await gate;
      reads.open--;
      if (fail[id]) throw fail[id];
      const c = connectors.find((x) => x.id === id);
      return { connector: c, online: !!c.online, resources: resources[id] ?? [] };
    },
    resource: async (id) => {
      reads.resource.push(id);
      if (fail[id]) throw fail[id];
      const c = byResource(id);
      if (!c) throw httpError(404);
      return { resource: resources[c.id].find((r) => r.id === id), connector: c, online: !!c.online };
    },
  };
}
const ids = (starters) => starters.map((s) => `${s.resource.id}${s.online ? "" : " (offline)"}`);

describe("which connectors the list says are online", () => {
  it("takes the server's word, and without one goes by the last heartbeat", () => {
    const now = Date.parse("2026-11-29T10:00:00Z");
    assert.equal(listedOnline(conn("a", { online: true }), now), true);
    assert.equal(listedOnline(conn("a", { online: false, last_seen_at: "2026-11-29T09:59:59Z" }), now), false);
    assert.equal(listedOnline({ ...conn("a"), online: undefined, last_seen_at: "2026-11-29T09:59:00Z" }, now), true);
    assert.equal(listedOnline({ ...conn("a"), online: undefined, last_seen_at: "2026-11-29T09:58:00Z" }, now), false);
    assert.equal(listedOnline({ ...conn("a"), online: undefined, last_seen_at: null }, now), false);
    assert.equal(listedOnline(conn("a", { online: true, state: "pending" }), now), false);
    assert.equal(listedOnline(conn("a", { online: true, state: "revoked" }), now), false);
  });
});

describe("one pass over the account's connectors", () => {
  it("reads only the connectors that are online, however many are not", async () => {
    const dead = Array.from({ length: 100 }, (_, i) => conn(`dead${i}`));
    const src = fakeSource([...dead, conn("live", { online: true })], { live: [res("project"), res("session", [{ operation: "settings.apply" }])], dead0: [res("old")] });
    assert.deepEqual(ids(await loadStarters(src, [], [])), ["project"]);
    assert.deepEqual([src.reads.list, src.reads.connector, src.reads.resource], [1, ["live"], []]);
  });

  it("reads the online ones at the same time", async () => {
    const src = fakeSource([conn("a", { online: true }), conn("b", { online: true }), conn("c", { online: true })], { a: [res("pa")], b: [res("pb")], c: [res("pc")] }, { hold: true });
    const pass = loadStarters(src, [], []);
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(src.reads.most, 3);
    src.release();
    assert.deepEqual(ids(await pass), ["pa", "pb", "pc"]);
  });

  it("also reads the hosts it is asked to keep, once each, when they are not online", async () => {
    const src = fakeSource([conn("live", { online: true }), conn("old")], { live: [res("project")], old: [res("last-used")] });
    assert.deepEqual(ids(await loadStarters(src, ["last-used", "project", "last-used", ""], [])), ["project", "last-used (offline)"]);
    assert.deepEqual([src.reads.connector, src.reads.resource], [["live"], ["last-used"]]);
  });

  it("leaves out a kept host that is gone, disconnected, or starts nothing", async () => {
    const src = fakeSource([conn("revoked", { state: "revoked" }), conn("plain")], { revoked: [res("r1")], plain: [res("p1", [])] });
    assert.deepEqual(ids(await loadStarters(src, ["r1", "p1", "nowhere"], [])), []);
  });

  it("keeps what it had for a connector it cannot read this time, unless the server says it is gone", async () => {
    const connectors = [conn("a", { online: true }), conn("b", { online: true }), conn("c", { online: true }), conn("old")];
    const resources = { a: [res("pa")], b: [res("pb")], c: [res("pc")], old: [res("po")] };
    const before = await loadStarters(fakeSource(connectors, resources), ["po"], []);
    assert.deepEqual(ids(before), ["pa", "pb", "pc", "po (offline)"]);
    const src = fakeSource(connectors, resources, { fail: { a: httpError(502), b: httpError(404), po: new TypeError("network") } });
    assert.deepEqual(ids(await loadStarters(src, ["po"], before)), ["pa", "pc", "po (offline)"]);
    const lost = fakeSource(connectors, resources, { fail: { po: httpError(403) } });
    assert.deepEqual(ids(await loadStarters(lost, ["po"], before)), ["pa", "pb", "pc"]);
  });

  it("fails only when the list itself cannot be read", async () => {
    await assert.rejects(loadStarters(fakeSource([], {}, { fail: { list: httpError(500) } }), [], []));
  });
});

describe("the starters every page shares", () => {
  const memory = (initial = {}) => {
    const data = new Map(Object.entries(initial));
    return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
  };
  const live = () => fakeSource([conn("live", { online: true })], { live: [res("project")] });

  it("shows nothing as loaded until a pass ends, then keeps a copy on the device", async () => {
    const storage = memory();
    const store = createStarterStore(live(), storage, () => []);
    assert.deepEqual(store.get(), { starters: [], loaded: false });
    assert.equal(store.age(), Infinity);
    let told = 0;
    const stop = store.subscribe(() => told++);
    await store.refresh();
    assert.deepEqual([ids(store.get().starters), store.get().loaded, told], [["project"], true, 1]);
    assert.deepEqual(ids(JSON.parse(storage.data.get(starterCacheKey)).starters), ["project"]);
    stop();
    await store.refresh();
    assert.equal(told, 1);
  });

  it("starts from what the device kept, before anything is read", () => {
    const first = memory();
    const kept = [{ resource: res("project"), connector: conn("live", { online: true }), online: true }];
    first.setItem(starterCacheKey, JSON.stringify({ starters: kept }));
    const src = live();
    const store = createStarterStore(src, first, () => []);
    assert.deepEqual([ids(store.get().starters), store.get().loaded, src.reads.list], [["project"], true, 0]);
    for (const bad of ["not json", "{}", JSON.stringify({ starters: [{ resource: {}, connector: {} }] }), JSON.stringify({ starters: "x" })]) {
      assert.deepEqual(createStarterStore(live(), memory({ [starterCacheKey]: bad }), () => []).get(), { starters: [], loaded: false });
    }
    assert.deepEqual(createStarterStore(live(), null, () => []).get(), { starters: [], loaded: false });
  });

  it("never runs two passes at once: a second request joins the first", async () => {
    const src = fakeSource([conn("live", { online: true })], { live: [res("project")] }, { hold: true });
    const store = createStarterStore(src, memory(), () => []);
    const first = store.refresh();
    const second = store.refresh();
    assert.equal(first, second);
    src.release();
    await second;
    assert.equal(src.reads.list, 1);
    await store.refresh();
    assert.equal(src.reads.list, 2);
  });

  it("asks which hosts to keep at each pass", async () => {
    const src = fakeSource([conn("live", { online: true }), conn("old")], { live: [res("project")], old: [res("last-used")] });
    let keep = [];
    const store = createStarterStore(src, memory(), () => keep);
    await store.refresh();
    assert.deepEqual(ids(store.get().starters), ["project"]);
    keep = ["last-used"];
    await store.refresh();
    assert.deepEqual(ids(store.get().starters), ["project", "last-used (offline)"]);
  });

  it("keeps what is shown when the list cannot be read, and counts it loaded", async () => {
    const storage = memory();
    const fail = {};
    const src = fakeSource([conn("live", { online: true })], { live: [res("project")] }, { fail });
    const store = createStarterStore(src, storage, () => []);
    await store.refresh();
    fail.list = httpError(503);
    await store.refresh();
    assert.deepEqual([ids(store.get().starters), store.get().loaded], [["project"], true]);
    const cold = createStarterStore(fakeSource([], {}, { fail: { list: httpError(503) } }), memory(), () => []);
    await cold.refresh();
    assert.deepEqual(cold.get(), { starters: [], loaded: true });
  });

  it("says how long ago the last pass ended", async () => {
    let now = 1000;
    const store = createStarterStore(live(), memory(), () => [], () => now);
    await store.refresh();
    now = 4500;
    assert.equal(store.age(), 3500);
  });

  it("forgets the account: nothing shown, nothing kept, and a pass under way shows nothing", async () => {
    const storage = memory();
    const src = fakeSource([conn("live", { online: true })], { live: [res("project")] }, { hold: true });
    const store = createStarterStore(src, storage, () => []);
    src.release();
    await store.refresh();
    assert.equal(storage.data.has(starterCacheKey), true);
    const held = fakeSource([conn("live", { online: true })], { live: [res("theirs")] }, { hold: true });
    const shared = createStarterStore(held, storage, () => []);
    const stale = shared.refresh();
    shared.forget();
    assert.deepEqual([shared.get(), storage.data.has(starterCacheKey), shared.age()], [{ starters: [], loaded: false }, false, Infinity]);
    // The next account's first pass is its own, not the one still running.
    const fresh = shared.refresh();
    assert.notEqual(fresh, stale);
    held.release();
    await Promise.all([stale, fresh]);
    assert.equal(held.reads.list, 2);
    assert.deepEqual(ids(shared.get().starters), ["theirs"]);
    assert.equal(storage.data.has(starterCacheKey), true);
  });

  it("drops a pass the account left behind, whenever it ends", async () => {
    const storage = memory();
    const held = fakeSource([conn("live", { online: true })], { live: [res("theirs")] }, { hold: true });
    const store = createStarterStore(held, storage, () => []);
    const stale = store.refresh();
    store.forget();
    held.release();
    await stale;
    assert.deepEqual([store.get(), storage.data.has(starterCacheKey), store.age()], [{ starters: [], loaded: false }, false, Infinity]);
  });

  it("does not keep a copy too big for the device's storage", async () => {
    const storage = memory({ [starterCacheKey]: JSON.stringify({ starters: [] }) });
    const big = { ...res("project"), snapshot: "x".repeat(1_600_000) };
    const store = createStarterStore(fakeSource([conn("live", { online: true })], { live: [big] }), storage, () => []);
    await store.refresh();
    assert.deepEqual([ids(store.get().starters), storage.data.has(starterCacheKey)], [["project"], false]);
    const full = { getItem: () => null, setItem: () => { throw new Error("QuotaExceededError"); }, removeItem: () => {} };
    const other = createStarterStore(live(), full, () => []);
    await other.refresh();
    assert.deepEqual(ids(other.get().starters), ["project"]);
  });
});
