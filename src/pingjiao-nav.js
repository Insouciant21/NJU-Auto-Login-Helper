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

export function createPendingListNavigator(options = {}) {
  const doc = options.doc;
  const win = options.win;
  const locationLike = options.locationLike || (() => win.location);
  const isVisible = options.isVisible || (el => defaultIsVisible(el, win));
  const setTimeoutFn = options.setTimeoutFn || ((fn, ms) => win.setTimeout(fn, ms));
  const clearTimeoutFn = options.clearTimeoutFn || (id => win.clearTimeout(id));
  const checkIntervalMs = options.checkIntervalMs ?? 800;
  const maxNavAttempts = options.maxNavAttempts ?? 5;

  let navTimer = null;
  let stopped = false;
  let attempts = 0;

  function stop() {
    stopped = true;
    if (navTimer != null) clearTimeoutFn(navTimer);
    navTimer = null;
  }

  function hasOpenForm() {
    return Array.from(doc.querySelectorAll("section.txwj")).some(isVisible);
  }

  function scheduleNext() {
    if (stopped) return;
    navTimer = setTimeoutFn(() => {
      navTimer = null;
      tick();
    }, checkIntervalMs);
  }

  function tick() {
    if (stopped) return;
    const loc = locationLike();
    if (!isEvaluationAppPage(loc) || isEvaluationListPage(loc)) {
      stop();
      return;
    }
    if (attempts >= maxNavAttempts) {
      stop();
      return;
    }
    attempts += 1;
    // Never navigate away from an open questionnaire.
    if (hasOpenForm()) {
      stop();
      return;
    }

    const item = findPendingEvaluationMenuItem(doc, isVisible);
    if (item) {
      // Only click each stable menu item a couple of times if navigation is slow.
      const stateKey = "njuPingjiaoClickedCount";
      const count = Number(item.dataset ? item.dataset[stateKey] || 0 : 0);
      if (count < 2) {
        if (item.dataset) item.dataset[stateKey] = String(count + 1);
        item.click();
      }
      scheduleNext();
      return;
    }

    // Fallback only on the application's landing page (no route yet), preserving gid_ query params.
    if (!loc.hash || loc.hash === "#" || loc.hash === "#/") {
      if (win.location) win.location.hash = "#/xspj";
    }
    scheduleNext();
  }

  function start() {
    if (navTimer != null) return;
    stopped = false;
    attempts = 0;
    tick();
  }

  return { start, stop };
}
