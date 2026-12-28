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

test("normalizes stored pingjiao settings defensively and ignores legacy auto-start", () => {
  assert.deepEqual(normalizePingjiaoSettings({ pingjiaoChoice: "一般", pingjiaoComment: "好", pingjiaoAutoStart: 1 }), {
    pingjiaoChoice: "一般", pingjiaoComment: "好"
  });
  assert.deepEqual(normalizePingjiaoSettings({ pingjiaoChoice: "满分", pingjiaoComment: "x".repeat(500) }), {
    pingjiaoChoice: "很好", pingjiaoComment: "x".repeat(300)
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
  const ui = mountPingjiaoUI({ navigator: { start() {}, stop() {} }, doc: document, win: window, storage, runnerFactory });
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
  const ui = mountPingjiaoUI({ navigator: { start() {}, stop() {} }, doc: document, win: window, storage, runnerFactory });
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
  const ui = mountPingjiaoUI({ navigator: { start() {}, stop() {} }, doc: document, win: window, storage, runnerFactory });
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


test("never auto-starts on load or hashchange and shows no open-pingjiao buttons", async () => {
  const { window, document, storage } = makeDomEnv({ pingjiaoAutoStart: true });
  let runCount = 0;
  const runnerFactory = () => ({
    completed: new Set(), unverified: new Map(), busy: false,
    requestStop() {},
    async run() { runCount += 1; return { status: "done" }; }
  });
  const ui = mountPingjiaoUI({ navigator: { start() {}, stop() {} }, doc: document, win: window, storage, runnerFactory });
  await new Promise(r => setTimeout(r, 10));
  // Trigger hashchange into list
  window.dispatchEvent(new window.Event("hashchange"));
  await new Promise(r => setTimeout(r, 10));
  assert.equal(runCount, 0, "must never auto-start even if legacy pingjiaoAutoStart=true in storage");

  const buttons = Array.from(ui.host._shadow.querySelectorAll("button")).map(b => b.textContent);
  assert.ok(!buttons.some(text => /打开.*评教/.test(text)), "panel must not offer opening evaluation pages");
  assert.match(ui.host._shadow.querySelector("p").textContent, /已有评语或选了其他评分会中止/);
  // Panel starts visible on list page with explicit 开始评教 button
  const startBtn = Array.from(ui.host._shadow.querySelectorAll("button")).find(b => b.textContent === "开始评教");
  assert.ok(startBtn);

  // Collapse panel -> launcher button becomes visible -> click reopens -> still does not auto-start
  const closeBtn = Array.from(ui.host._shadow.querySelectorAll("button")).find(b => b.textContent === "收起");
  closeBtn.click();
  const launcher = Array.from(ui.host._shadow.querySelectorAll("button")).find(b => b.textContent === "NJU 评教助手");
  launcher.click();
  await new Promise(r => setTimeout(r, 10));
  assert.equal(runCount, 0);

  // Clicking 开始评教 runs exactly once
  startBtn.click();
  await new Promise(r => setTimeout(r, 10));
  assert.equal(runCount, 1);
});

test("popup and options have no open-pingjiao or auto-start controls and options.js still works", () => {
  const popup = requireFs("popup.html");
  const options = requireFs("options.html");
  assert.ok(!popup.includes("open-pingjiao") && !popup.includes("pingjiao-auto-start"));
  assert.ok(!options.includes("open-pingjiao") && !options.includes("pingjiao-auto-start"));
  assert.ok(options.includes("点击页面上的「开始评教」按钮，插件会自动进入「待我评教」"));

  const optSource = readFileSync(new URL("../src/options.js", import.meta.url), "utf8");
  const els = {};
  for (const sel of ["#settings-form", "#save-status", "#student-id", "#password", "#auto-fill", "#auto-captcha", "#auto-login", "#open-login"]) {
    els[sel] = {
      value: "", checked: true, textContent: "",
      addEventListener(name, fn) { this["on_" + name] = fn; }
    };
  }
  let saved = null;
  const chrome = {
    runtime: { lastError: null },
    tabs: { create() {} },
    storage: { local: {
      get(defaults, cb) { cb(defaults); },
      set(vals, cb) { saved = vals; if (cb) cb(); }
    } }
  };
  runInNewContext(optSource, { document: { querySelector: s => els[s] }, chrome, window: { setTimeout() {} } });
  els["#settings-form"].on_submit({ preventDefault() {} });
  assert.ok(saved && Object.keys(saved).every(k => ["studentId", "password", "autoFill", "autoCaptcha", "autoLogin"].includes(k)));
});

test("watch and build both include pingjiao entry", () => {
  const pkg = JSON.parse(requireFs("package.json"));
  assert.ok(pkg.scripts.build.includes("src/pingjiao.js"));
  assert.ok(pkg.scripts.watch.includes("src/pingjiao.js"));
});

function requireFs(rel) {
  return readFileSync(new URL("../" + rel, import.meta.url), "utf8");
}

test("shows panel inside evaluation app without auto-clicking menu, and enters list on 开始评教 click", async () => {
  const { window, document, storage } = makeDomEnv({}, {
    origin: "https://ehallapp.nju.edu.cn", pathname: "/jwapp/sys/wspjyyapp/*default/index.do", hash: "#/sy"
  });
  let menuClicks = 0;
  let runCount = 0;
  const menu = document.createElement("a");
  menu.textContent = "待我评教";
  menu.click = () => {
    menuClicks += 1;
    window.location.hash = "#/xspj";
    window.dispatchEvent(new window.Event("hashchange"));
  };
  document.body.appendChild(menu);

  const runnerFactory = () => ({
    completed: new Set(), unverified: new Map(), busy: false, stopRequested: false,
    requestStop() { this.stopRequested = true; },
    async run() { runCount += 1; return { status: "done" }; }
  });
  const enterList = async opts => {
    assert.equal(opts.doc, document);
    const menuEl = document.querySelector("a");
    menuEl.click();
    for (let i = 0; i < 10 && window.location.hash !== "#/xspj"; i++) await new Promise(r => setTimeout(r, 10));
    return true;
  };
  const ui = mountPingjiaoUI({ enterList, doc: document, win: window, storage, runnerFactory });
  await new Promise(r => setTimeout(r, 10));
  window.dispatchEvent(new window.Event("hashchange"));
  assert.equal(menuClicks, 0, "must not click menu on load or hashchange");
  assert.equal(runCount, 0, "must not run on load or hashchange");
  const panel = ui.host._shadow.querySelector(".panel");
  assert.equal(panel.hidden, false, "panel is visible inside evaluation app even before reaching list");

  const startBtn = Array.from(ui.host._shadow.querySelectorAll("button")).find(b => b.textContent === "开始评教");
  startBtn.click();
  await new Promise(r => setTimeout(r, 30));
  assert.equal(menuClicks, 1, "clicking 开始评教 clicks 待我评教 once");
  assert.equal(runCount, 1, "runner runs after list is reached");
});

test("does not start runner when entering list fails or is stopped", async () => {
  const { window, document, storage } = makeDomEnv({}, {
    origin: "https://ehallapp.nju.edu.cn", pathname: "/jwapp/sys/wspjyyapp/*default/index.do", hash: "#/sy"
  });
  let runCount = 0;
  const runnerFactory = () => ({
    completed: new Set(), unverified: new Map(), busy: false,
    requestStop() {},
    async run() { runCount += 1; return { status: "done" }; }
  });
  let rejectNav;
  const enterList = () => new Promise((resolve, reject) => { rejectNav = reject; });
  const ui = mountPingjiaoUI({ enterList, doc: document, win: window, storage, runnerFactory });
  const shadow = ui.host._shadow;
  const startBtn = Array.from(shadow.querySelectorAll("button")).find(b => b.textContent === "开始评教");
  const stopBtn = Array.from(shadow.querySelectorAll("button")).find(b => b.textContent === "停止");
  startBtn.click();
  assert.equal(startBtn.disabled, true);
  stopBtn.click();
  rejectNav(new Error("已手动停止。"));
  await new Promise(r => setTimeout(r, 10));
  assert.equal(runCount, 0);
  assert.equal(startBtn.disabled, false, "start button re-enabled after failed/cancelled navigation");
  assert.equal(shadow.querySelector(".detail[aria-live]").textContent, "已停止");
  assert.match(shadow.querySelectorAll(".detail")[1].textContent, /已手动停止|未提交/);
});

test("refuses to start runner while a questionnaire form is already open even on #/xspj hash", async () => {
  const { window, document, storage } = makeDomEnv();
  let runCount = 0;
  let enterCalls = 0;
  const form = document.createElement("section");
  form.className = "txwj";
  document.body.appendChild(form);
  const runnerFactory = () => ({
    completed: new Set(), unverified: new Map(), busy: false,
    requestStop() {},
    async run() { runCount += 1; return { status: "done" }; }
  });
  const ui = mountPingjiaoUI({
    isVisible: () => true,
    enterList: async () => { enterCalls += 1; return true; },
    doc: document, win: window, storage, runnerFactory
  });
  await ui.start();
  assert.equal(runCount, 0);
  assert.equal(enterCalls, 0);
});

test("integration: real enterPendingList runs inside mountPingjiaoUI after 开始评教 click", async () => {
  const { window, document, storage } = makeDomEnv({}, {
    origin: "https://ehallapp.nju.edu.cn", pathname: "/jwapp/sys/wspjyyapp/*default/index.do", hash: "#/home"
  });
  let menuClicks = 0;
  let runHash = null;
  const menu = document.createElement("a");
  menu.textContent = "待我评教";
  menu.click = () => {
    menuClicks += 1;
    window.location.hash = "#/xspj";
  };
  document.body.appendChild(menu);

  const runnerFactory = () => ({
    completed: new Set(), unverified: new Map(), busy: false,
    requestStop() {},
    async run() { runHash = window.location.hash; return { status: "done" }; }
  });
  const ui = mountPingjiaoUI({
    isVisible: () => true,
    doc: document, win: window, storage, runnerFactory
  });
  await ui.start();
  assert.equal(menuClicks, 1);
  assert.equal(runHash, "#/xspj");
});

test("snapshots choice and comment at click time and disables editing during navigation (P1 regression)", async () => {
  const { window, document, storage } = makeDomEnv({}, {
    origin: "https://ehallapp.nju.edu.cn", pathname: "/jwapp/sys/wspjyyapp/*default/index.do", hash: "#/sy"
  });
  const runnerCalls = [];
  const runnerFactory = opts => ({
    completed: new Set(), unverified: new Map(), busy: false,
    requestStop() {},
    async run() { runnerCalls.push({ choice: opts.choice, comment: opts.comment }); return { status: "done" }; }
  });
  let resolveNav;
  const enterList = () => new Promise(r => { resolveNav = r; });
  const ui = mountPingjiaoUI({
    enterList,
    doc: document, win: window, storage, runnerFactory
  });
  const shadow = ui.host._shadow;
  const select = shadow.querySelector("select");
  const textarea = shadow.querySelector("textarea");
  Object.defineProperty(select, "value", {
    get() { const opt = Array.from(select.querySelectorAll("option")).find(o => o.selected); return opt ? opt.value : ""; },
    set(v) { for (const opt of select.querySelectorAll("option")) opt.selected = opt.value === v; },
    configurable: true
  });
  select.value = "很好";
  textarea.value = "初始评语";

  const startBtn = Array.from(shadow.querySelectorAll("button")).find(b => b.textContent === "开始评教");
  startBtn.click();
  assert.equal(select.disabled, true, "select disabled during navigation");
  assert.equal(textarea.disabled, true, "comment disabled during navigation");

  // Simulate user typing during navigation before focus leaves the textarea
  textarea.value = "正在输入，尚未写完";
  select.value = "较差";
  window.location.hash = "#/xspj";
  resolveNav(true);
  await new Promise(r => setTimeout(r, 20));

  assert.deepEqual(runnerCalls, [{ choice: "很好", comment: "初始评语" }]);
  assert.equal(select.disabled, false);
  assert.equal(textarea.disabled, false);
});

test("refuses to start runner when an open form appears together with the list route after navigation", async () => {
  const { window, document, storage } = makeDomEnv({}, {
    origin: "https://ehallapp.nju.edu.cn", pathname: "/jwapp/sys/wspjyyapp/*default/index.do", hash: "#/sy"
  });
  let runCount = 0;
  const runnerFactory = () => ({
    completed: new Set(), unverified: new Map(), busy: false,
    requestStop() {},
    async run() { runCount += 1; return { status: "done" }; }
  });
  const enterList = async () => {
    window.location.hash = "#/xspj";
    const form = document.createElement("section");
    form.className = "txwj";
    document.body.appendChild(form);
    return true;
  };
  const ui = mountPingjiaoUI({
    isVisible: () => true,
    enterList,
    doc: document, win: window, storage, runnerFactory
  });
  await ui.start();
  assert.equal(runCount, 0);
  assert.match(ui.host._shadow.querySelectorAll(".detail")[1].textContent, /未关闭的问卷/);
});
