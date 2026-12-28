import { CHOICE_LABELS, isEvaluationListPage } from "./pingjiao-core.js";
import { MAX_COMMENT_LENGTH, PingjiaoRunner } from "./pingjiao-runner.js";

export const PINGJIAO_DEFAULT_SETTINGS = Object.freeze({
  pingjiaoAutoStart: false,
  pingjiaoChoice: "很好",
  pingjiaoComment: ""
});

export function normalizePingjiaoSettings(raw) {
  const choice = raw && CHOICE_LABELS.includes(raw.pingjiaoChoice) ? raw.pingjiaoChoice : "很好";
  const comment = raw && typeof raw.pingjiaoComment === "string"
    ? raw.pingjiaoComment.slice(0, MAX_COMMENT_LENGTH)
    : "";
  return {
    pingjiaoAutoStart: Boolean(raw && raw.pingjiaoAutoStart),
    pingjiaoChoice: choice,
    pingjiaoComment: comment
  };
}

const STYLE_TEXT = `
  :host { all: initial; }
  * { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "Microsoft YaHei", sans-serif; }
  .launcher, .panel {
    position: fixed; right: 20px; bottom: 20px; z-index: 2147483647;
  }
  .launcher {
    padding: 11px 18px; border: 0; border-radius: 24px; cursor: pointer;
    background: #1d4ed8; color: #fff; font-size: 14px; font-weight: 600;
    box-shadow: 0 8px 24px rgba(29, 78, 216, 0.3);
  }
  .panel {
    width: min(380px, calc(100vw - 32px)); max-height: 78vh; overflow: auto;
    padding: 16px; border: 1px solid #d9e2ec; border-radius: 12px; background: #fff;
    color: #1f2933; font-size: 13px; line-height: 1.5;
    box-shadow: 0 12px 36px rgba(15, 23, 42, 0.2);
  }
  [hidden] { display: none !important; }
  h2 { margin: 0 0 6px; font-size: 15px; }
  p { margin: 0 0 10px; color: #52606d; font-size: 12px; }
  label { display: block; margin: 8px 0 4px; font-weight: 600; }
  select, textarea {
    width: 100%; padding: 6px 8px; border: 1px solid #bcccdc; border-radius: 6px;
    background: #fff; color: #1f2933; font: inherit;
  }
  textarea { min-height: 56px; resize: vertical; }
  progress { width: 100%; margin: 8px 0; accent-color: #1d4ed8; }
  .detail { white-space: pre-wrap; overflow-wrap: anywhere; margin: 8px 0; color: #334e68; }
  .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }
  button { padding: 7px 12px; border: 1px solid #9fb3c8; border-radius: 6px; background: #fff; color: #1f2933; font: inherit; font-weight: 600; cursor: pointer; }
  button.primary { border-color: #1d4ed8; background: #1d4ed8; color: #fff; }
  button.danger { border-color: #dc2626; color: #dc2626; }
  button:disabled { opacity: 0.5; cursor: default; }
`;

export function mountPingjiaoUI(options = {}) {
  const doc = options.doc || document;
  const win = options.win || window;
  const storage = options.storage || (win.chrome && win.chrome.storage ? win.chrome.storage.local : null);
  const runnerFactory = options.runnerFactory || (opts => new PingjiaoRunner(opts));
  const hostId = "nju-helper-pingjiao-host";

  if (doc.getElementById(hostId)) return null;
  const host = doc.createElement("div");
  host.id = hostId;
  const root = host.attachShadow({ mode: "closed" });
  (doc.documentElement || doc.body).appendChild(host);

  const style = doc.createElement("style");
  style.textContent = STYLE_TEXT;
  root.appendChild(style);

  function make(tag, className, text) {
    const el = doc.createElement(tag);
    if (className) el.className = className;
    if (text != null) el.textContent = text;
    return el;
  }

  const launcher = make("button", "launcher", "NJU 评教助手");
  launcher.type = "button";
  const panel = make("div", "panel");
  panel.hidden = true;
  panel.appendChild(make("h2", "", "NJU 自动评教"));
  panel.appendChild(make("p", "", "提交后无法撤回。默认跳过非标准问卷、已有评语或已预选其他答案的问卷。"));

  const choiceLabel = make("label", "", "默认评分");
  const choiceSelect = make("select");
  for (const label of CHOICE_LABELS) {
    const option = make("option", "", label);
    option.value = label;
    choiceSelect.appendChild(option);
  }
  choiceLabel.appendChild(choiceSelect);

  const commentLabel = make("label", "", "评语（留空则不填写）");
  const commentInput = make("textarea");
  commentInput.maxLength = MAX_COMMENT_LENGTH;
  commentInput.placeholder = "可选，最多 " + MAX_COMMENT_LENGTH + " 字";
  commentLabel.appendChild(commentInput);

  const autoLabel = make("label");
  const autoCheckbox = make("input");
  autoCheckbox.type = "checkbox";
  autoLabel.appendChild(autoCheckbox);
  autoLabel.appendChild(doc.createTextNode(" 进入待我评教列表后自动开始"));

  const progressTitle = make("div", "detail");
  progressTitle.setAttribute("aria-live", "polite");
  const meter = make("progress");
  meter.max = 1;
  meter.value = 0;
  meter.hidden = true;
  const detail = make("div", "detail");

  const actions = make("div", "actions");
  const startBtn = make("button", "primary", "开始评教");
  startBtn.type = "button";
  const stopBtn = make("button", "danger", "停止");
  stopBtn.type = "button";
  stopBtn.hidden = true;
  const openListBtn = make("button", "", "打开评教列表");
  openListBtn.type = "button";
  const closeBtn = make("button", "", "收起");
  closeBtn.type = "button";
  actions.append(startBtn, stopBtn, openListBtn, closeBtn);

  panel.append(choiceLabel, commentLabel, autoLabel, meter, progressTitle, detail, actions);
  root.append(launcher, panel);

  let settings = { ...PINGJIAO_DEFAULT_SETTINGS };
  let runner = null;
  let autoStartedThisLoad = false;
  const completedKeys = new Set();
  const unverifiedJobs = new Map();

  function persistSettings(patch) {
    settings = { ...settings, ...patch };
    if (storage && typeof storage.set === "function") {
      storage.set({ ...settings }, () => {});
    }
  }

  choiceSelect.addEventListener("change", () => {
    const picked = choiceSelect.value;
    if (CHOICE_LABELS.includes(picked)) persistSettings({ pingjiaoChoice: picked });
  });
  commentInput.addEventListener("change", () => persistSettings({ pingjiaoComment: commentInput.value }));
  autoCheckbox.addEventListener("change", () => persistSettings({ pingjiaoAutoStart: autoCheckbox.checked }));

  function selectedChoice() {
    const value = choiceSelect.value;
    if (CHOICE_LABELS.includes(value)) return value;
    return settings.pingjiaoChoice || "很好";
  }

  function refreshVisibility() {
    const onList = isEvaluationListPage(win.location);
    launcher.hidden = !onList || !panel.hidden;
    panel.hidden = !onList ? true : panel.hidden;
    if (!onList && runner && runner.busy) runner.requestStop();
  }

  function showPanel() {
    if (!isEvaluationListPage(win.location)) return;
    panel.hidden = false;
    launcher.hidden = true;
  }

  function applySettings(next) {
    settings = normalizePingjiaoSettings(next);
    for (const opt of choiceSelect.options) opt.selected = opt.value === settings.pingjiaoChoice;
    if (choiceSelect.value !== settings.pingjiaoChoice) {
      const fallback = Array.from(choiceSelect.options).find(opt => opt.value === settings.pingjiaoChoice);
      if (fallback) {
        for (const opt of choiceSelect.options) opt.selected = opt === fallback;
      }
    }
    commentInput.value = settings.pingjiaoComment;
    autoCheckbox.checked = settings.pingjiaoAutoStart;
  }

  async function start() {
    if (runner && runner.busy) return;
    if (!isEvaluationListPage(win.location)) {
      win.alert("请先在「待我评教」列表页（#/xspj）使用评教助手。");
      return;
    }
    showPanel();
    persistSettings({
      pingjiaoChoice: selectedChoice(),
      pingjiaoComment: commentInput.value,
      pingjiaoAutoStart: autoCheckbox.checked
    });
    startBtn.disabled = true;
    stopBtn.hidden = false;
    stopBtn.disabled = false;
    closeBtn.disabled = true;
    openListBtn.hidden = true;
    meter.hidden = false;
    meter.max = 1;
    meter.value = 0;
    progressTitle.textContent = "正在准备…";
    detail.textContent = "";

    runner = runnerFactory({
      doc, win, locationLike: () => win.location,
      choice: selectedChoice(), comment: commentInput.value,
      onProgress: event => {
        progressTitle.textContent = event.title || "";
        detail.textContent = event.detail || "";
        if (event.stage === "job") {
          const parts = String(event.title || "").split("/");
          const cur = parseFloat(parts[0]);
          const max = parseFloat(parts[1]);
          if (Number.isFinite(cur) && Number.isFinite(max) && max > 0) {
            meter.max = max;
            meter.value = cur - 1;
          }
        } else if (event.stage === "done-item") {
          meter.value = Math.min(meter.max, meter.value + 1);
        }
      }
    });
    runner.completed = completedKeys;
    runner.unverified = unverifiedJobs;
    try {
      await runner.run();
    } finally {
      for (const key of runner.completed) completedKeys.add(key);
      for (const [key, value] of runner.unverified) unverifiedJobs.set(key, value);
      startBtn.disabled = false;
      stopBtn.hidden = true;
      stopBtn.disabled = false;
      closeBtn.disabled = false;
      openListBtn.hidden = false;
      refreshVisibility();
    }
  }

  launcher.addEventListener("click", showPanel);
  startBtn.addEventListener("click", () => { start(); });
  stopBtn.addEventListener("click", () => {
    if (runner) runner.requestStop();
    stopBtn.disabled = true;
    detail.textContent = "正在停止…（已发出的请求无法撤回）";
  });
  closeBtn.addEventListener("click", () => {
    if (runner && runner.busy) return;
    panel.hidden = true;
    refreshVisibility();
  });
  openListBtn.addEventListener("click", () => {
    win.open("https://ehallapp.nju.edu.cn/jwapp/sys/wspjyyapp/*default/index.do#/xspj", "_blank", "noopener");
  });

  win.addEventListener("hashchange", () => {
    refreshVisibility();
    if (isEvaluationListPage(win.location) && settings.pingjiaoAutoStart && !autoStartedThisLoad) {
      autoStartedThisLoad = true;
      start();
    }
  });

  if (win.chrome && win.chrome.storage && win.chrome.storage.onChanged && typeof win.chrome.storage.onChanged.addListener === "function") {
    win.chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      const next = { ...settings };
      let changed = false;
      for (const key of Object.keys(PINGJIAO_DEFAULT_SETTINGS)) {
        if (Object.prototype.hasOwnProperty.call(changes, key)) {
          next[key] = changes[key].newValue;
          changed = true;
        }
      }
      if (changed) applySettings(next);
    });
  }

  if (storage && typeof storage.get === "function") {
    storage.get(PINGJIAO_DEFAULT_SETTINGS, stored => {
      if (win.chrome && win.chrome.runtime && win.chrome.runtime.lastError) return;
      applySettings(stored);
      refreshVisibility();
      if (isEvaluationListPage(win.location) && settings.pingjiaoAutoStart && !autoStartedThisLoad) {
        autoStartedThisLoad = true;
        start();
      }
    });
  } else {
    applySettings(settings);
    refreshVisibility();
  }

  return { start, showPanel, host };
}
