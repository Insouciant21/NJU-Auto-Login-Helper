import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { runInNewContext } from "node:vm";

function source(name) {
  return readFileSync(new URL("../src/" + name + ".js", import.meta.url), "utf8");
}

function element() {
  return {
    value: "", dataset: {}, isConnected: true,
    getBoundingClientRect: () => ({ width: 100, height: 30 }),
    getAttribute: () => null, matches: () => true,
    classList: { add() {}, remove() {}, contains: () => false },
    dispatchEvent() {}, querySelector: () => null
  };
}

function page(extra = {}) {
  const timers = [];
  const events = {};
  const state = { clicks: 0, drags: 0 };
  const nodes = {
    "#username": element(), "#password": element(),
    "#pwdLoginDiv #login_submit": { ...element(), click() { state.clicks++; } },
    ...extra
  };
  const status = element();
  const document = {
    documentElement: {},
    addEventListener(name, handler) { events[name] = handler; },
    querySelector: selector => selector === ".nju-autologin-status" ? status : nodes[selector],
    querySelectorAll: selector => nodes[selector] ? [nodes[selector]] : []
  };
  runInNewContext(source("content").replace(/^import .*$/gm, ""), {
    document, Event, console: { ...console, info() {} },
    window: {
      getComputedStyle: () => ({}),
      setTimeout(callback, delay) { timers.push({ callback, delay }); },
      clearTimeout() {}
    },
    chrome: {
      runtime: { getURL: () => "" },
      storage: {
        local: { get(defaults, callback) { callback({ ...defaults, studentId: "saved", password: "fake" }); } },
        onChanged: { addListener(handler) { events.settings = handler; } }
      }
    },
    MutationObserver: class {
      constructor(handler) { this.handler = handler; }
      observe(target, options) {
        if (target === document.documentElement && !options.attributes) events.dom = this.handler;
      }
      disconnect() {}
    },
    ocrInit: async () => {}, recognise: async () => ({ text: "ABCD" }),
    findSliderOffset: async () => ({ score: 1 }), dragSlider: async () => { state.drags++; }
  });
  async function fire(delay) {
    await setImmediate();
    const index = timers.findIndex(timer => timer.delay === delay);
    assert.notEqual(index, -1, "missing timer " + delay);
    timers.splice(index, 1)[0].callback();
    await setImmediate();
  }
  return { state, events, nodes, timers, fire };
}

test("a visible challenge prevents premature and duplicate clicks", async () => {
  const { state, fire, timers } = page({ "#captchaResponse": element(), "#captchaImg": { ...element(), src: "mock" } });
  assert.ok(!timers.some(timer => timer.delay === 250));
  await fire(400);
  assert.equal(state.clicks, 1);
});

test("manual edits survive DOM updates and cancel pending submission", async () => {
  const { nodes, events, fire, state } = page();
  const username = nodes["#username"];
  username.value = "";
  events.input({ isTrusted: true, target: username });
  events.dom([{ target: {}, addedNodes: [{}], removedNodes: [] }]);
  await fire(100);
  await fire(250);
  assert.equal(username.value, "");
  assert.equal(state.clicks, 0);
});

test("new settings replace untouched values and cancel the old timer", async () => {
  const { nodes, events, fire, state } = page();
  events.settings({ studentId: { newValue: "new" }, autoLogin: { newValue: false } }, "local");
  await fire(100);
  await fire(250);
  assert.equal(nodes["#username"].value, "new");
  assert.equal(state.clicks, 0);
});

test("changing images cannot bypass the automatic attempt limit", async () => {
  const { nodes, events, fire, state } = page({
    "#slider-img1": { ...element(), src: "initial" },
    "#slider-img2": { ...element(), src: "piece" },
    "#sliderDiv .slider": element(), "#sliderDiv": element()
  });
  await setImmediate();
  for (let index = 0; index < 6; index++) {
    nodes["#slider-img1"].src = String(index);
    events.dom([{ target: {}, addedNodes: [{}], removedNodes: [] }]);
    await fire(100);
  }
  assert.equal(state.drags, 4);
});

test("storage errors never report a successful save", () => {
  const fields = {};
  const chrome = { runtime: {}, storage: { local: {
    get(defaults, callback) { callback(defaults); },
    set(values, callback) { chrome.runtime.lastError = { message: "failed" }; callback(); }
  } } };
  const document = { querySelector(selector) {
    return fields[selector] ??= { addEventListener(name, handler) { this[name] = handler; } };
  } };
  runInNewContext(source("options"), { chrome, document, window: { setTimeout() {} } });
  fields["#settings-form"].submit({ preventDefault() {} });
  assert.match(fields["#save-status"].textContent, /保存失败/);
});
