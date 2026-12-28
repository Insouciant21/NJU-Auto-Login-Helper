import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { mountPingjiaoUI, normalizePingjiaoSettings } from "../src/pingjiao-ui.js";

function setupPage(hash = "#/xspj") {
  const { window, document } = parseHTML("<!doctype html><html><head></head><body></body></html>");
  const location = { origin: "https://ehallapp.nju.edu.cn", pathname: "/jwapp/sys/wspjyyapp/*default/index.do", hash };
  Object.defineProperty(window, "location", { value: location, configurable: true });
  return { window, document, location };
}

test("normalizes stored pingjiao settings defensively", () => {
  assert.deepEqual(normalizePingjiaoSettings({ pingjiaoChoice: "一般", pingjiaoComment: "好", pingjiaoAutoStart: 1 }), {
    pingjiaoChoice: "一般", pingjiaoComment: "好", pingjiaoAutoStart: true
  });
  assert.deepEqual(normalizePingjiaoSettings({ pingjiaoChoice: "满分", pingjiaoComment: "x".repeat(500) }), {
    pingjiaoChoice: "很好", pingjiaoComment: "x".repeat(300), pingjiaoAutoStart: false
  });
});


function makeDomEnv(initialStored = {}, locationLike = null) {
  const { window, document } = parseHTML("<!doctype html><html><head></head><body></body></html>");
  const location = locationLike || { origin: "https://ehallapp.nju.edu.cn", pathname: "/jwapp/sys/wspjyyapp/*default/index.do", hash: "#/xspj" };
  Object.defineProperty(window, "location", { value: location, configurable: true });

  const origCreate = document.createElement.bind(document);
  document.createElement = tag => {
    const el = origCreate(tag);
    if (tag === "div" && !el.id) {
      el.attachShadow = () => { el._shadow = origCreate("div"); return el._shadow; };
    }
    return el;
  };
  document.getElementById = () => null;

  let store = { ...initialStored };
  const listeners = [];
  const storage = {
    get(defaults, cb) { cb({ ...defaults, ...store }); },
    set(vals, cb) {
      store = { ...store, ...vals };
      for (const fn of listeners) fn(Object.fromEntries(Object.entries(vals).map(([k, v]) => [k, { newValue: v }])), "local");
      if (cb) cb();
    }
  };
  const fakeChrome = { storage: { local: storage, onChanged: { addListener: fn => listeners.push(fn) } }, runtime: { lastError: null } };
  window.chrome = fakeChrome;
  window.alert = () => {};
  return { window, document, storage, getStore: () => store, fakeChrome };
}

test("uses the user's currently selected rating from dropdown", async () => {
  const { window, document, storage } = makeDomEnv();
  const calls = [];
  const runnerFactory = opts => ({
    completed: new Set(), unverified: new Map(), busy: false,
    requestStop() {},
    async run() { calls.push(opts.choice); return { status: "done" }; }
  });
  const ui = mountPingjiaoUI({ doc: document, win: window, storage, runnerFactory });
  const shadow = ui.host._shadow;
  const select = shadow.querySelector("select");
  Object.defineProperty(select, "value", {
    get() { const opt = Array.from(select.querySelectorAll("option")).find(o => o.selected); return opt ? opt.value : ""; },
    set(v) { for (const opt of select.querySelectorAll("option")) opt.selected = opt.value === v; },
    configurable: true
  });
  select.value = "较差";
  select.dispatchEvent(new window.Event("change"));
  await ui.start();
  assert.deepEqual(calls, ["较差"]);
});

test("preserves completed and unverified records across multiple starts on the same page", async () => {
  const { window, document, storage } = makeDomEnv();
  const seen = [];
  const runnerFactory = opts => {
    const r = {
      completed: new Set(), unverified: new Map(), busy: false,
      requestStop() {},
      async run() {
        seen.push({ completedBefore: new Set(this.completed), unverifiedBefore: new Map(this.unverified) });
        if (seen.length === 1) {
          this.unverified.set("JXB-F1", { key: "JXB-F1" });
          this.completed.add("JXB-A1");
        }
        return { status: "done" };
      }
    };
    return r;
  };
  const ui = mountPingjiaoUI({ doc: document, win: window, storage, runnerFactory });
  await ui.start();
  await ui.start();
  assert.equal(seen[1].unverifiedBefore.has("JXB-F1"), true);
  assert.equal(seen[1].completedBefore.has("JXB-A1"), true);
});

test("stops button disabled state resets immediately on rerun and end of run", async () => {
  const { window, document, storage } = makeDomEnv();
  let release;
  const runnerFactory = opts => ({
    completed: new Set(), unverified: new Map(), busy: false,
    requestStop() {},
    run() { return new Promise(r => { release = r; }); }
  });
  const ui = mountPingjiaoUI({ doc: document, win: window, storage, runnerFactory });
  const shadow = ui.host._shadow;
  const startBtn = Array.from(shadow.querySelectorAll("button")).find(b => b.textContent === "开始评教");
  const stopBtn = Array.from(shadow.querySelectorAll("button")).find(b => b.textContent === "停止");
  startBtn.click();
  stopBtn.click();
  assert.equal(stopBtn.disabled, true);
  release({ status: "stopped" });
  await new Promise(r => setTimeout(r, 10));
  assert.equal(stopBtn.disabled, false);
  startBtn.click();
  assert.equal(stopBtn.disabled, false);
  release({ status: "done" });
  await new Promise(r => setTimeout(r, 10));
});

test("login form save never overwrites pingjiaoAutoStart changed elsewhere and toggle saves immediately outside form", () => {
  const optSource = readFileSync(new URL("../src/options.js", import.meta.url), "utf8");
  const els = {};
  for (const sel of ["#settings-form", "#save-status", "#student-id", "#password", "#auto-fill", "#auto-captcha", "#auto-login", "#pingjiao-auto-start", "#open-login", "#open-pingjiao"]) {
    els[sel] = {
      value: sel === "#student-id" ? "" : sel === "#password" ? "" : "",
      checked: sel === "#pingjiao-auto-start",
      listeners: {},
      addEventListener(name, fn) { this.listeners[name] = fn; },
      click() { if (this.listeners.click) this.listeners.click({ preventDefault() {} }); }
    };
  }
  els["#pingjiao-auto-start"].checked = true;
  const store = { studentId: "", password: "", autoFill: true, autoCaptcha: true, autoLogin: true, pingjiaoAutoStart: true };
  const changeListeners = [];
  const storage = {
    get(defaults, cb) { cb({ ...defaults, ...store }); },
    set(vals, cb) {
      Object.assign(store, vals);
      for (const fn of changeListeners) fn(Object.fromEntries(Object.entries(vals).map(([k, v]) => [k, { newValue: v }])), "local");
      if (cb) cb();
    },
    onChanged: { addListener: fn => changeListeners.push(fn) }
  };
  const document = { querySelector: sel => els[sel] || null };
  const chrome = { storage: { local: storage, onChanged: storage.onChanged }, runtime: { lastError: null }, tabs: { create() {} } };
  runInNewContext(optSource, { document, chrome, window: { setTimeout() {} } });

  // Toggle off outside form -> immediately persisted without touching required fields
  els["#pingjiao-auto-start"].checked = false;
  els["#pingjiao-auto-start"].listeners.change();
  assert.equal(store.pingjiaoAutoStart, false);

  // Simulate stale UI where checkbox was not synced and then user edits autoLogin and submits
  els["#pingjiao-auto-start"].checked = true;
  els["#auto-login"].checked = false;
  els["#settings-form"].listeners.submit({ preventDefault() {} });
  assert.equal(store.pingjiaoAutoStart, false, "stale checkbox value must not be written on login save");
  assert.equal(store.autoLogin, false);
});

test("pingjiaoAutoStart is outside the login form in popup and options, and watch covers pingjiao entry", () => {
  const popup = requireFs("popup.html");
  const options = requireFs("options.html");
  const pkg = JSON.parse(requireFs("package.json"));
  const popupFormEnd = popup.indexOf("</form>");
  assert.ok(popup.indexOf('id="pingjiao-auto-start"') > popupFormEnd);
  const optFormEnd = options.indexOf("</form>");
  assert.ok(options.indexOf('id="pingjiao-auto-start"') > optFormEnd);
  assert.ok(pkg.scripts.build.includes("src/pingjiao.js"));
  assert.ok(pkg.scripts.watch.includes("src/pingjiao.js"));
  assert.ok(pkg.scripts.watch.includes("--outdir=dist"));
});

function requireFs(rel) {
  return readFileSync(new URL("../" + rel, import.meta.url), "utf8");
}
