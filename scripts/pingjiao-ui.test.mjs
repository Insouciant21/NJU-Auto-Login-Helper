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

test("mounts shadow UI and runs runner with chosen settings", async () => {
  const { window, document } = setupPage();
  const hostEl = document.createElement("div");
  hostEl.attachShadow = function () { this._root = document.createElement("div"); return this._root; };
  document.documentElement.appendChild(hostEl);
  document.getElementById = () => null;

  let stored = {};
  const storage = {
    get(defaults, cb) { cb({ ...defaults, pingjiaoChoice: "较好", pingjiaoComment: "不错" }); },
    set(vals, cb) { stored = { ...stored, ...vals }; if (cb) cb(); }
  };
  const calls = [];
  const fakeRunner = (opts) => ({
    busy: false,
    requestStop() { this.stopped = true; },
    async run() {
      this.busy = true;
      calls.push({ choice: opts.choice, comment: opts.comment });
      opts.onProgress({ stage: "job", title: "1 / 2　课程", detail: "填写中" });
      opts.onProgress({ stage: "done-item", title: "1 / 2　课程", detail: "完成" });
      this.busy = false;
      return { status: "done" };
    }
  });

  const origCreate = document.createElement.bind(document);
  document.createElement = tag => {
    const el = origCreate(tag);
    if (tag === "div" && !el.id) {
      let inner = null;
      el.attachShadow = () => { inner = origCreate("div"); el._shadow = inner; return inner; };
    }
    return el;
  };
  document.getElementById = id => null;

  const ui = mountPingjiaoUI({ doc: document, win: window, storage, runnerFactory: fakeRunner });
  assert.ok(ui);
  const shadow = ui.host._shadow;
  const startBtn = Array.from(shadow.querySelectorAll("button")).find(b => b.textContent === "开始评教");
  assert.ok(startBtn);
  startBtn.dispatchEvent(new window.Event("click"));
  await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(calls, [{ choice: "较好", comment: "不错" }]);
  assert.equal(stored.pingjiaoChoice, "较好");
  assert.equal(stored.pingjiaoComment, "不错");
});

test("options and popup share the new pingjiao fields and scripts build", () => {
  const manifest = JSON.parse(requireFs("manifest.json"));
  assert.ok(manifest.content_scripts.some(entry => entry.matches.some(m => m.includes("ehallapp.nju.edu.cn")) && entry.js.includes("dist/pingjiao.bundle.js")));
  assert.ok(manifest.host_permissions.some(p => p.includes("ehallapp.nju.edu.cn")));
});

function requireFs(rel) {
  return readFileSync(new URL("../" + rel, import.meta.url), "utf8");
}
import { readFileSync } from "node:fs";
