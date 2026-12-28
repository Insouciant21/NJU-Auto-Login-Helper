import {
  EVALUATION_LIST_HASH,
  EVALUATION_ORIGIN,
  EVALUATION_PATH_PREFIX,
  compact,
  defaultIsVisible,
  isControlDisabled,
  isEvaluationListPage,
  textOf
} from "./pingjiao-core.js";

const MENU_SELECTOR = 'a, li, span, div, [role="menuitem"], [role="tab"], .menu-item, .nav-item, [data-href], [data-url]';

export function isEvaluationAppPage(locationLike) {
  return Boolean(locationLike &&
    locationLike.origin === EVALUATION_ORIGIN &&
    typeof locationLike.pathname === "string" &&
    locationLike.pathname.startsWith(EVALUATION_PATH_PREFIX));
}

export function isWithinQuestionnaire(el) {
  return Boolean(el && el.closest("section.txwj, .bh-paper-pile-body, .pj-card, .ckdwpj"));
}

export function isMenuItemDisabled(el) {
  const control = el && typeof el.closest === "function"
    ? el.closest('li, a, button, [role="menuitem"], [role="tab"], .menu-item, .nav-item') || el
    : el;
  return isControlDisabled(el) || isControlDisabled(control);
}

export function findPendingEvaluationMenuItem(doc, isVisible = el => defaultIsVisible(el, doc.defaultView)) {
  const candidates = Array.from(doc.querySelectorAll(MENU_SELECTOR)).filter(el => {
    if (!isVisible(el) || isMenuItemDisabled(el)) return false;
    if (isWithinQuestionnaire(el)) return false;
    return compact(textOf(el)) === "待我评教";
  });
  // Keep only innermost matches (leaf label + clickable wrapper can both have the exact text).
  const leaves = candidates.filter(el => !candidates.some(other => other !== el && el.contains(other)));
  // If multiple distinct top-level menu items both say 待我评教, prefer visible ones; still only click one.
  return leaves.length > 0 ? leaves[0] : null;
}

export function buildListHashUrl(href) {
  if (typeof href !== "string") return null;
  const url = new URL(href);
  url.hash = "/xspj";
  return url.href;
}

export async function enterPendingList(options = {}) {
  const doc = options.doc;
  const win = options.win;
  const locationLike = options.locationLike || (() => win.location);
  const isVisible = options.isVisible || (el => defaultIsVisible(el, win));
  const sleep = options.sleep || (ms => new Promise(resolve => win.setTimeout(resolve, ms)));
  const now = options.now || (() => Date.now());
  const shouldStop = options.shouldStop || (() => false);
  const onStatus = options.onStatus || (() => {});
  const timeoutMs = options.timeoutMs ?? 10000;

  if (isEvaluationListPage(locationLike())) return true;
  if (!isEvaluationAppPage(locationLike())) {
    throw new Error("请在「网上评教」应用页面中使用评教助手。");
  }

  const deadline = now() + timeoutMs;
  const clicked = new WeakSet();
  let hashFallbackDone = false;
  onStatus("正在进入「待我评教」列表…");

  while (now() < deadline) {
    if (shouldStop()) throw new Error("已手动停止。");
    const loc = locationLike();
    if (!isEvaluationAppPage(loc)) throw new Error("页面已离开「网上评教」应用，已停止。");
    if (isEvaluationListPage(loc)) return true;

    const openForms = Array.from(doc.querySelectorAll("section.txwj")).filter(isVisible);
    if (openForms.length > 0) {
      throw new Error("检测到已打开的问卷，请先关闭问卷并回到列表后再点击「开始评教」。");
    }

    const item = findPendingEvaluationMenuItem(doc, isVisible);
    if (item && !clicked.has(item)) {
      clicked.add(item);
      item.click();
    } else if (!item && !hashFallbackDone && (!loc.hash || loc.hash === "#" || loc.hash === "#/")) {
      hashFallbackDone = true;
      if (win.location) win.location.hash = "#/xspj";
    }
    await sleep(200);
  }
  throw new Error("未能自动进入「待我评教」列表，请手动点击左侧「待我评教」后再点击「开始评教」。");
}
