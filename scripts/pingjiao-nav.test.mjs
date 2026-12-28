import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import {
  buildListHashUrl,
  createPendingListNavigator,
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
    configurable: true
  });
  let fakeNow = 0;
  const timers = [];
  const setTimeoutFn = (fn, ms) => {
    const id = timers.length + 1;
    timers.push({ id, fn, at: fakeNow + ms });
    return id;
  };
  const clearTimeoutFn = id => {
    const idx = timers.findIndex(t => t.id === id);
    if (idx >= 0) timers.splice(idx, 1);
  };
  function advance(ms) {
    const target = fakeNow + ms;
    while (true) {
      timers.sort((a, b) => a.at - b.at);
      if (!timers.length || timers[0].at > target) break;
      const timer = timers.shift();
      fakeNow = timer.at;
      timer.fn();
    }
    fakeNow = target;
  }
  return { window, document, location, setTimeoutFn, clearTimeoutFn, advance };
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

test("clicks 待我评教 menu item automatically without auto-starting evaluation", async () => {
  const env = makeEnv('<nav><a id="menu">待我评教</a></nav><div id="status">首页</div>', "");
  let clicks = 0;
  env.document.getElementById("menu").click = () => {
    clicks += 1;
    env.location.hash = "#/xspj";
    env.location.href = env.location.pathname + "?gid_=ABC123#/xspj";
  };
  const nav = createPendingListNavigator({
    doc: env.document, win: env.window, locationLike: () => env.location,
    isVisible, setTimeoutFn: env.setTimeoutFn, clearTimeoutFn: env.clearTimeoutFn, checkIntervalMs: 500
  });
  nav.start();
  env.advance(2000);
  assert.equal(clicks, 1, "clicks once and stops once on the list page");
  assert.equal(env.location.hash, "#/xspj");
});

test("falls back to setting #/xspj hash in place when menu is not yet rendered and hash is empty", () => {
  const env = makeEnv('<div>首页内容</div>', "");
  const nav = createPendingListNavigator({
    doc: env.document, win: env.window, locationLike: () => env.location,
    isVisible, setTimeoutFn: env.setTimeoutFn, clearTimeoutFn: env.clearTimeoutFn, checkIntervalMs: 800
  });
  nav.start();
  env.advance(100);
  assert.equal(env.location.hash, "#/xspj");
});

test("does not navigate away from an open questionnaire form or other hash pages without menu", () => {
  const env = makeEnv('<section class="txwj"><div>正在填写问卷</div></section>', "/detail");
  const before = env.location.hash;
  const nav = createPendingListNavigator({
    doc: env.document, win: env.window, locationLike: () => env.location,
    isVisible, setTimeoutFn: env.setTimeoutFn, clearTimeoutFn: env.clearTimeoutFn, checkIntervalMs: 800
  });
  nav.start();
  env.advance(10000);
  assert.equal(env.location.hash, before, "must not navigate away from open form or non-list hash pages");
});

test("caps menu click attempts to avoid infinite clicking loops", () => {
  const env = makeEnv('<nav><a id="menu">待我评教</a></nav>', "");
  let clicks = 0;
  env.document.getElementById("menu").click = () => { clicks += 1; };
  const nav = createPendingListNavigator({
    doc: env.document, win: env.window, locationLike: () => env.location,
    isVisible, setTimeoutFn: env.setTimeoutFn, clearTimeoutFn: env.clearTimeoutFn, checkIntervalMs: 500, maxNavAttempts: 5
  });
  nav.start();
  env.advance(30000);
  assert.ok(clicks <= 2, "menu item is clicked at most twice per navigation session, got " + clicks);
});

test("skips disabled menu wrapper labels and falls back to enabled sibling", () => {
  const env = makeEnv(`
    <nav>
      <ul>
        <li id="m1" role="menuitem" aria-disabled="true" class="bh-disabled"><span id="s1">待我评教</span></li>
        <li id="m2" role="menuitem"><span id="s2">待我评教</span></li>
      </ul>
    </nav>
  `, "/home");
  assert.equal(findPendingEvaluationMenuItem(env.document, isVisible).id, "s2");

  env.document.getElementById("m2").remove();
  assert.equal(findPendingEvaluationMenuItem(env.document, isVisible), null);
  let clicks = 0;
  env.document.getElementById("s1").click = () => { clicks += 1; };
  const nav = createPendingListNavigator({
    doc: env.document, win: env.window, locationLike: () => env.location,
    isVisible, setTimeoutFn: env.setTimeoutFn, clearTimeoutFn: env.clearTimeoutFn
  });
  nav.start();
  env.advance(2000);
  assert.equal(clicks, 0, "never clicks label inside disabled menu wrapper");
});

test("stops immediately when visible questionnaire form coexists with clickable menu on non-list route", () => {
  const env = makeEnv(`
    <nav><a id="menu">待我评教</a></nav>
    <section class="txwj"><div>正在填写问卷</div></section>
  `, "/xspj/detail");
  let clicks = 0;
  env.document.getElementById("menu").click = () => { clicks += 1; };
  const nav = createPendingListNavigator({
    doc: env.document, win: env.window, locationLike: () => env.location,
    isVisible, setTimeoutFn: env.setTimeoutFn, clearTimeoutFn: env.clearTimeoutFn, checkIntervalMs: 500
  });
  nav.start();
  env.advance(10000);
  assert.equal(clicks, 0, "must never click menu while a questionnaire is open");
  assert.equal(env.location.hash, "#/xspj/detail");
});

test("stops cleanly on non-list hash pages when no menu is rendered", () => {
  const env = makeEnv("<div>历史记录页面</div>", "/lsjl");
  const nav = createPendingListNavigator({
    doc: env.document, win: env.window, locationLike: () => env.location,
    isVisible, setTimeoutFn: env.setTimeoutFn, clearTimeoutFn: env.clearTimeoutFn, checkIntervalMs: 500
  });
  nav.start();
  env.advance(10000);
  assert.equal(env.location.hash, "#/lsjl");
});
