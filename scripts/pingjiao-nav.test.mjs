import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import {
  buildListHashUrl,
  enterPendingList,
  findPendingEvaluationMenuItem,
  isEvaluationAppPage
} from "../src/pingjiao-nav.js";

const isVisible = el => Boolean(el && el.isConnected !== false && !el.hidden);

function makeEnv(html, hash = "") {
  const { window, document } = parseHTML("<!doctype html><html><body>" + html + "</body></html>");
  const location = {
    origin: "https://ehallapp.nju.edu.cn",
    pathname: "/jwapp/sys/wspjyyapp/*default/index.do",
    href: "https://ehallapp.nju.edu.cn/jwapp/sys/wspjyyapp/*default/index.do?gid_=ABC123#" + hash,
    hash: hash ? "#" + hash : ""
  };
  Object.defineProperty(window, "location", {
    get() { return location; },
    set(value) {
      location.href = String(value);
      const idx = String(value).indexOf("#");
      location.hash = idx >= 0 ? String(value).slice(idx) : "";
    },
    configurable: true
  });
  return { window, document, location };
}

test("recognizes the evaluation app pages beyond just the list route", () => {
  assert.equal(isEvaluationAppPage({ origin: "https://ehallapp.nju.edu.cn", pathname: "/jwapp/sys/wspjyyapp/*default/index.do" }), true);
  assert.equal(isEvaluationAppPage({ origin: "https://ehall.nju.edu.cn", pathname: "/jwapp/sys/wspjyyapp/" }), false);
  assert.equal(isEvaluationAppPage({ origin: "https://ehallapp.nju.edu.cn", pathname: "/otherapp/" }), false);
});

test("builds list URL preserving gid_ query parameters", () => {
  const url = buildListHashUrl("https://ehallapp.nju.edu.cn/jwapp/sys/wspjyyapp/*default/index.do?t_s=1798435851219&gid_=WmpRVXdmaE9i&EMAP_LANG=zh&THEME=#/xspj");
  const parsed = new URL(url);
  assert.equal(parsed.searchParams.get("gid_"), "WmpRVXdmaE9i");
  assert.equal(parsed.hash, "#/xspj");
});

test("finds visible 待我评教 menu item and never matches 立即评教 or questionnaire text", () => {
  const env = makeEnv(`
    <nav><ul><li id="m1">待我评教</li><li id="m2">已评教</li><li id="m3">我已评教</li></ul></nav>
    <div class="pj-card"><button id="go" data-action="xspj立即评教">立即评教</button></div>
    <section class="txwj"><button id="inner">待我评教</button></section>
  `);
  const found = findPendingEvaluationMenuItem(env.document, isVisible);
  assert.equal(found && found.id, "m1");
});

test("skips disabled menu wrapper labels and prefers enabled sibling", () => {
  const env = makeEnv(`
    <nav><ul>
      <li id="m1" role="menuitem" aria-disabled="true" class="bh-disabled"><span id="s1">待我评教</span></li>
      <li id="m2" role="menuitem"><span id="s2">待我评教</span></li>
    </ul></nav>
  `, "/home");
  assert.equal(findPendingEvaluationMenuItem(env.document, isVisible).id, "s2");
  env.document.getElementById("m2").remove();
  assert.equal(findPendingEvaluationMenuItem(env.document, isVisible), null);
});

test("enterPendingList clicks 待我评教 menu once and resolves on #/xspj without auto-submitting", async () => {
  const env = makeEnv('<nav><a id="menu">待我评教</a></nav><div id="status">首页</div>', "/sy");
  let clicks = 0;
  env.document.getElementById("menu").click = () => {
    clicks += 1;
    env.location.hash = "#/xspj";
  };
  let nowValue = 0;
  const ok = await enterPendingList({
    doc: env.document, win: env.window, locationLike: () => env.location, isVisible,
    now: () => nowValue,
    sleep: async ms => { nowValue += ms; },
    timeoutMs: 3000
  });
  assert.equal(ok, true);
  assert.equal(clicks, 1);
  assert.equal(env.location.hash, "#/xspj");
});

test("enterPendingList resolves immediately when already on list page without clicking", async () => {
  const env = makeEnv('<nav><a id="menu">待我评教</a></nav>', "/xspj");
  let clicks = 0;
  env.document.getElementById("menu").click = () => { clicks += 1; };
  const ok = await enterPendingList({ doc: env.document, win: env.window, locationLike: () => env.location, isVisible });
  assert.equal(ok, true);
  assert.equal(clicks, 0);
});

test("enterPendingList falls back to setting #/xspj hash when menu is not rendered on empty-hash landing page", async () => {
  const env = makeEnv("<div>首页内容</div>", "");
  let nowValue = 0;
  const ok = await enterPendingList({
    doc: env.document, win: env.window, locationLike: () => env.location, isVisible,
    now: () => nowValue,
    sleep: async ms => { nowValue += ms; },
    timeoutMs: 3000
  });
  assert.equal(ok, true);
  assert.equal(env.location.hash, "#/xspj");
});

test("enterPendingList refuses to click when an open questionnaire form is visible on non-list route", async () => {
  const env = makeEnv('<nav><a id="menu">待我评教</a></nav><section class="txwj">问卷</section>', "/history");
  let clicks = 0;
  env.document.getElementById("menu").click = () => { clicks += 1; };
  await assert.rejects(() => enterPendingList({
    doc: env.document, win: env.window, locationLike: () => env.location, isVisible, timeoutMs: 1000
  }), /已打开的问卷/);
  assert.equal(clicks, 0);
  assert.equal(env.location.hash, "#/history");
});

test("enterPendingList supports manual stop and timeout without navigating non-empty hashes blindly", async () => {
  const env = makeEnv("<div>历史记录</div>", "/lsjl");
  let nowValue = 0;
  await assert.rejects(() => enterPendingList({
    doc: env.document, win: env.window, locationLike: () => env.location, isVisible,
    now: () => nowValue,
    sleep: async ms => { nowValue += ms; },
    timeoutMs: 1000
  }), /未能自动进入/);
  assert.equal(env.location.hash, "#/lsjl");

  await assert.rejects(() => enterPendingList({
    doc: env.document, win: env.window, locationLike: () => env.location, isVisible,
    shouldStop: () => true, timeoutMs: 1000
  }), /已手动停止/);
});

test("enterPendingList rejects when list route and open questionnaire appear together", async () => {
  const env = makeEnv('<nav><a id="menu">待我评教</a></nav>', "/sy");
  let clicks = 0;
  env.document.getElementById("menu").click = () => {
    clicks += 1;
    env.location.hash = "#/xspj";
    const form = env.document.createElement("section");
    form.className = "txwj";
    env.document.body.appendChild(form);
  };
  let nowValue = 0;
  await assert.rejects(() => enterPendingList({
    doc: env.document, win: env.window, locationLike: () => env.location, isVisible,
    now: () => nowValue, sleep: async ms => { nowValue += ms; }, timeoutMs: 5000
  }), /已打开的问卷/);
  assert.equal(clicks, 1);
});

test("enterPendingList does not write #/xspj fallback when menu exists but is disabled", async () => {
  const env = makeEnv('<nav><li role="menuitem" aria-disabled="true"><span>待我评教</span></li></nav>', "");
  let nowValue = 0;
  await assert.rejects(() => enterPendingList({
    doc: env.document, win: env.window, locationLike: () => env.location, isVisible,
    now: () => nowValue, sleep: async ms => { nowValue += ms; }, timeoutMs: 1000
  }), /未能自动进入/);
  assert.equal(env.location.hash, "", "must not bypass disabled menu via hash fallback");
});

test("enterPendingList clicks menu at most once per navigation even if DOM re-renders before route changes", async () => {
  const env = makeEnv('<nav id="nav"><a id="menu">待我评教</a></nav>', "/sy");
  let clicks = 0;
  const attachClick = node => {
    node.click = () => {
      clicks += 1;
      env.document.getElementById("nav").innerHTML = '<a id="menu">待我评教</a>';
      attachClick(env.document.getElementById("menu"));
    };
  };
  attachClick(env.document.getElementById("menu"));
  let nowValue = 0;
  await assert.rejects(() => enterPendingList({
    doc: env.document, win: env.window, locationLike: () => env.location, isVisible,
    now: () => nowValue, sleep: async ms => { nowValue += ms; }, timeoutMs: 1000
  }), /未能自动进入/);
  assert.equal(clicks, 1, "menu must be clicked only once during a single start navigation");
});

test("enterPendingList checks route one final time before reporting timeout", async () => {
  const env = makeEnv('<nav><a id="menu">待我评教</a></nav>', "/sy");
  env.document.getElementById("menu").click = () => {};
  let nowValue = 0;
  const ok = await enterPendingList({
    doc: env.document, win: env.window, locationLike: () => env.location, isVisible,
    now: () => nowValue,
    sleep: async ms => {
      nowValue += ms;
      if (nowValue >= 1000 && env.location.hash !== "#/xspj") env.location.hash = "#/xspj";
    },
    timeoutMs: 1000
  });
  assert.equal(ok, true);
  assert.equal(env.location.hash, "#/xspj");
});
