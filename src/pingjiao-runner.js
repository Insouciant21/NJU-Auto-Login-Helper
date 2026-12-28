import {
  CHOICE_LABELS,
  DEFAULT_CHOICE,
  FORM_SELECTOR,
  KINDS,
  compact,
  defaultIsVisible,
  findJobButton,
  findKindTab,
  getActivePanel,
  getKind,
  getTabTotal,
  inspectQuestionnaire,
  isCategoryLoaded,
  isControlDisabled,
  isEvaluationListPage,
  isFinishedStatus,
  readCategoryCards,
  textOf,
  visibleForms,
  visibleTabs
} from "./pingjiao-core.js";

const POPUP_SELECTOR = [
  '[role="dialog"]', '[role="alertdialog"]', ".bh-dialog-wrapper", ".bh-dialog-page",
  ".bh-dialog", ".bh-dialog-container", ".bh-modal", ".bh-modal-dialog", ".layui-layer",
  ".sweet-alert", ".jqx-window", ".modal-dialog", ".messager-window",
  ".bh-dialog-content", ".bh-dialog-body"
].join(",");

const DIALOG_DONE_RE = /(?:提交|评教|评价|操作)(?:已)?成功|问卷已提交|已完成评教/;
const DIALOG_CONFIRM_RE = /(?:确定|确认|是否|要)(?:继续|立即|直接|现在)?提交|提交.{0,16}(?:不可|无法|不能|不允许|将不|将无法).{0,6}(?:修改|更改|撤销|编辑)|是否.{0,10}提交/;
const DIALOG_BUTTON_RE = /^(确认提交|确定提交|提交|确定|确认|是|好的|我知道了|知道了|好|返回列表)$/;

export const MAX_COMMENT_LENGTH = 300;
const MAX_JOBS_PER_RUN = 100;

function assertState(condition, message) {
  if (!condition) throw new Error(message);
}

export function listBlockingPopups(doc, isVisible) {
  return Array.from(doc.querySelectorAll(POPUP_SELECTOR))
    .filter(isVisible)
    .filter(el => !el.querySelector("section.txwj, section.ckdwpj"));
}

export function classifySubmitDialog(doc, isVisible) {
  const popups = listBlockingPopups(doc, isVisible);
  for (let i = popups.length - 1; i >= 0; i--) {
    const el = popups[i];
    if (el.querySelector('textarea, input:not([type="button"]):not([type="hidden"]), select')) continue;
    const text = compact(el.innerText || textOf(el));
    const done = DIALOG_DONE_RE.test(text);
    const confirm = !done && DIALOG_CONFIRM_RE.test(text);
    if (!done && !confirm) continue;
    const controls = Array.from(el.querySelectorAll('a, button, [role="button"], .bh-btn, .bh-dialog-btn, input[type="button"]'))
      .filter(isVisible)
      .filter(btn => DIALOG_BUTTON_RE.test(compact(textOf(btn) || btn.value || "")) && !isControlDisabled(btn));
    if (controls.length === 1) return { done, button: controls[0] };
  }
  return null;
}

export function findPostSubmitPrompt(doc, kindKey, isVisible) {
  if (kindKey !== "final") return null;
  for (const box of Array.from(doc.querySelectorAll('.jqx-window[role="dialog"], [role="dialog"]')).filter(isVisible)) {
    const title = box.querySelector("h3, [role='heading'], .jqx-window-header");
    if (!compact(textOf(title)).includes("推荐我最喜爱老师")) continue;
    const skip = Array.from(box.querySelectorAll("button")).filter(el => compact(textOf(el)) === "暂不推荐" && isVisible(el) && !isControlDisabled(el));
    if (skip.length === 1) return { type: "recommend", button: skip[0] };
  }
  for (const box of Array.from(doc.querySelectorAll(".bh-modal")).filter(isVisible)) {
    const message = compact(textOf(box.querySelector(".bh-dialog-content")));
    if (!/^该教学班存在助教教师还未评教，立即去评教吗[?？]$/.test(message)) continue;
    const later = Array.from(box.querySelectorAll("a.bh-dialog-btn, button"))
      .filter(el => compact(textOf(el)) === "暂时不评" && isVisible(el) && !isControlDisabled(el));
    if (later.length === 1) return { type: "assistant", button: later[0] };
  }
  return null;
}

function setTextareaValue(doc, field, value) {
  const view = doc.defaultView || globalThis;
  const proto = view.HTMLTextAreaElement && view.HTMLTextAreaElement.prototype;
  const descriptor = proto && Object.getOwnPropertyDescriptor(proto, "value");
  if (descriptor && descriptor.set) descriptor.set.call(field, value);
  else field.value = value;
  if (typeof view.Event === "function" && typeof field.dispatchEvent === "function") {
    field.dispatchEvent(new view.Event("input", { bubbles: true }));
    field.dispatchEvent(new view.Event("change", { bubbles: true }));
  }
}

export class PingjiaoRunner {
  constructor(options) {
    this.doc = options.doc;
    this.win = options.win;
    this.locationLike = options.locationLike || (() => this.win.location);
    this.sleep = options.sleep || (ms => new Promise(resolve => this.win.setTimeout(resolve, ms)));
    this.now = options.now || (() => Date.now());
    this.isVisible = options.isVisible || (el => defaultIsVisible(el, this.win));
    this.onProgress = options.onProgress || (() => {});
    this.choice = options.choice || DEFAULT_CHOICE;
    this.comment = typeof options.comment === "string" ? options.comment : "";

    assertState(CHOICE_LABELS.includes(this.choice), "不支持的评分选项：" + this.choice);
    assertState(this.comment.length <= MAX_COMMENT_LENGTH, "评语长度不能超过 " + MAX_COMMENT_LENGTH + " 字。");

    this.completed = new Set();
    this.unverified = new Set();
    this.busy = false;
    this.stopRequested = false;
    this.submitSent = false;
  }

  requestStop() {
    if (!this.busy) return;
    this.stopRequested = true;
  }

  guard() {
    assertState(!this.stopRequested, "已手动停止。已发出的提交无法撤回，请核对页面状态。");
    assertState(isEvaluationListPage(this.locationLike()), "页面已离开「待我评教」列表，已停止。");
  }

  press(el) {
    this.guard();
    assertState(this.isVisible(el) && !isControlDisabled(el), "操作控件当前不可用，请检查页面提示。");
    el.click();
  }

  async waitFor(predicate, message, timeoutMs = 12000) {
    const deadline = this.now() + timeoutMs;
    while (true) {
      this.guard();
      const value = predicate();
      if (value) return value;
      if (this.now() >= deadline) throw new Error(message);
      await this.sleep(140);
    }
  }

  assertSameForm(form) {
    this.guard();
    const forms = visibleForms(this.doc, this.isVisible);
    assertState(forms.length === 1 && forms[0] === form, "问卷已切换或关闭，已停止。");
  }

  assertNoPopups() {
    assertState(listBlockingPopups(this.doc, this.isVisible).length === 0, "页面存在未处理的弹窗提示，请先手动核对。");
  }

  async selectTab(kind) {
    assertState(visibleForms(this.doc, this.isVisible).length === 0, "请先关闭当前问卷，回到「待我评教」列表。");
    const tab = await this.waitFor(() => findKindTab(this.doc, kind, this.isVisible),
      "找不到「" + kind.title + "」分类，请确认停留在「待我评教」列表。");

    if (!getActivePanel(this.doc, kind, this.isVisible)) {
      const target = tab.querySelector(".jqx-tabs-titleContentWrapper") || tab;
      this.press(target);
      await this.sleep(700);
      if (!getActivePanel(this.doc, kind, this.isVisible) && this.isVisible(target)) {
        this.press(target);
      }
    }
    await this.waitFor(() => isCategoryLoaded(this.doc, kind, getActivePanel(this.doc, kind, this.isVisible), this.isVisible),
      kind.title + "列表未加载完成，未按空列表处理。");
    await this.sleep(300);
    this.guard();
    return readCategoryCards(this.doc, kind, this.isVisible);
  }

  closeUnverifiedForm() {
    const forms = visibleForms(this.doc, this.isVisible);
    if (forms.length !== 1) return false;
    const form = forms[0];
    const body = form.closest(".bh-paper-pile-body");
    const formName = body && textOf(body.querySelector(".wj-div"));
    const headers = Array.from(form.querySelectorAll(".wjzb-card-title")).filter(this.isVisible);
    const wjdms = new Set(headers.map(h => h.getAttribute("data-x-wjdm")));
    for (const key of this.unverified) {
      const parsed = JSON.parse(key);
      const wjdm = parsed[3];
      const expectedTeachers = [...parsed[5]].sort();
      if (!wjdms.has(wjdm) || wjdms.size !== 1) continue;
      const kind = KINDS.find(k => k.action === parsed[0]);
      if (!kind || kind.formName !== formName) continue;
      const teachers = [...new Set(Array.from(form.querySelectorAll(".sc-panel-js")).map(el => textOf(el)))].sort();
      if (JSON.stringify(teachers) !== JSON.stringify(expectedTeachers)) continue;
      const wrapper = form.closest(".bh-paper-pile-dialog-container");
      const closeIcons = wrapper ? Array.from(wrapper.querySelectorAll(".bh-paper-pile-closeIcon")).filter(this.isVisible) : [];
      if (closeIcons.length !== 1) return false;
      this.press(closeIcons[0]);
      return true;
    }
    return false;
  }

  async scan() {
    this.guard();
    await this.waitFor(() => visibleTabs(this.doc, this.isVisible).length > 0, "评教列表未加载，请进入「待我评教」列表。", 18000);
    if (visibleForms(this.doc, this.isVisible).length > 0) {
      if (this.closeUnverifiedForm()) {
        await this.waitFor(() => visibleForms(this.doc, this.isVisible).length === 0, "未能关闭上次未确认的问卷窗口，请手动关闭后重试。", 5000);
        await this.sleep(500);
      } else {
        assertState(false, "请先回到「待我评教」列表并关闭已打开的问卷。");
      }
    }

    const original = KINDS.find(kind => getActivePanel(this.doc, kind, this.isVisible));
    const found = [];
    const notices = [];
    for (const kind of KINDS) {
      this.onProgress({ stage: "scan", title: "正在读取" + kind.title, detail: "扫描待评问卷列表" });
      const { pending, unknown, total } = await this.selectTab(kind);
      const count = pending.reduce((sum, item) => sum + item.names.length, 0);
      if (total != null && count < total) {
        notices.push(kind.title + "标注 " + total + " 人，当前仅 " + count + " 人可自动填写。");
      }
      if (unknown.length) notices.push(kind.title + "未纳入：" + unknown.join("、"));
      for (const item of pending) found.push(item);
    }
    if (original && !getActivePanel(this.doc, original, this.isVisible)) await this.selectTab(original);
    return { found, notices };
  }

  async openJob(job) {
    const kind = getKind(job.kindKey);
    const { pending, total, cardCount } = await this.selectTab(kind);
    job.beforeCount = total;
    job.beforeCards = cardCount;
    assertState(!listBlockingPopups(this.doc, this.isVisible).length, "页面上存在待处理弹窗，请先手动关闭。");
    assertState(pending.some(item => item.key === job.key), "课程「" + job.course + "」已不在待参加列表。");

    const button = findJobButton(this.doc, job, this.isVisible);
    this.press(button);
    const form = await this.waitFor(() => {
      const forms = visibleForms(this.doc, this.isVisible);
      if (forms.length !== 1) return null;
      const candidate = forms[0];
      const body = candidate.closest(".bh-paper-pile-body");
      const countMatch = body && compact(textOf(body.querySelector(".timu-title"))).match(/共(\d+)个题目/);
      return countMatch && Number(countMatch[1]) > 0 &&
        candidate.querySelectorAll(".wjzb-card").length === Number(countMatch[1]) &&
        candidate.querySelectorAll('footer.saveBtn [data-action="提交"]').length === 1 ? candidate : null;
    }, "问卷未加载完成，请查看页面提示。");
    await this.sleep(900);
    this.assertSameForm(form);
    return form;
  }

  async fillJob(form, job) {
    const inspect = (verifyFilled) => inspectQuestionnaire(this.doc, form, job, {
      isVisible: this.isVisible,
      choice: this.choice,
      comment: this.comment,
      verifyFilled
    });
    const plan = inspect(false);
    this.assertNoPopups();

    for (let i = 0; i < plan.radioSteps.length; i++) {
      this.assertSameForm(form);
      const { radio } = plan.radioSteps[i];
      const label = radio.closest("label");
      if (!radio.checked) this.press(label && compact(textOf(label)) === plan.choice && this.isVisible(label) ? label : radio);
      if (!radio.checked) {
        await this.sleep(450);
        this.assertSameForm(form);
        this.assertNoPopups();
        if (!radio.checked) this.press(radio);
      }
      assertState(radio.checked, "未能选中「" + plan.choice + "」，已停止。");
      if (i % 6 === 5) await this.sleep(50);
    }

    for (const step of plan.commentSteps) {
      this.assertSameForm(form);
      setTextareaValue(this.doc, step.field, step.value);
    }

    await this.sleep(320);
    this.assertSameForm(form);
    return inspect(true);
  }

  isJobConfirmedInList(job) {
    const kind = getKind(job.kindKey);
    const panel = getActivePanel(this.doc, kind, this.isVisible);
    if (!isCategoryLoaded(this.doc, kind, panel, this.isVisible)) return false;
    const { cardCount } = readCategoryCards(this.doc, kind, this.isVisible);
    const cards = Array.from(panel.querySelectorAll(".pj-card")).filter(this.isVisible);
    const same = cards.filter(card => {
      const button = card.querySelector(".card-btn");
      if (button && button.dataset && button.dataset.jxbid && button.dataset.jxbid !== job.jxbid) return false;
      const raw = textOf(card.querySelector(".bpjs"));
      const course = raw.split("--").slice(1).join("--").trim() || raw;
      return course === job.course;
    });
    if (same.some(card => isFinishedStatus(textOf(card.querySelector(".title .bh-tag"))))) return true;
    if (same.length > 0) return false;
    return Boolean(job.beforeCount != null && getTabTotal(this.doc, kind, this.isVisible) === job.beforeCount - job.names.length) ||
      (job.beforeCards > 1 && cardCount === job.beforeCards - 1);
  }

  async submitJob(form, job, submitButton) {
    this.assertSameForm(form);
    this.assertNoPopups();
    this.press(submitButton);
    this.submitSent = true;

    let confirmed = false, accepted = false, closed = false, switched = false;
    let leftAt = 0, successAt = 0;
    const handledPrompts = new Set();
    const start = this.now();
    const kind = getKind(job.kindKey);

    await this.waitFor(() => {
      const now = this.now();
      if (confirmed || accepted || !this.isVisible(form)) {
        const extra = findPostSubmitPrompt(this.doc, job.kindKey, this.isVisible);
        if (extra && !handledPrompts.has(extra.type)) {
          handledPrompts.add(extra.type);
          this.press(extra.button);
          leftAt = 0;
          return false;
        }
      }

      const modal = classifySubmitDialog(this.doc, this.isVisible);
      if (modal) {
        if (modal.done && !accepted) {
          accepted = true;
          successAt = now;
          this.press(modal.button);
          return false;
        }
        if (!modal.done && !confirmed && !accepted && this.isVisible(form)) {
          this.assertSameForm(form);
          inspectQuestionnaire(this.doc, form, job, {
            isVisible: this.isVisible, choice: this.choice, comment: this.comment, verifyFilled: true
          });
          confirmed = true;
          this.press(modal.button);
          return false;
        }
      }

      if (listBlockingPopups(this.doc, this.isVisible).length > 0) return false;
      if (this.isVisible(form)) {
        if (accepted && !closed && now - successAt > 1600) {
          const wrapper = form.closest(".bh-paper-pile-dialog-container");
          const close = wrapper ? Array.from(wrapper.querySelectorAll(".bh-paper-pile-closeIcon")).filter(this.isVisible) : [];
          if (close.length === 1) {
            closed = true;
            this.press(close[0]);
          }
        }
        return false;
      }

      if (visibleForms(this.doc, this.isVisible).length || !visibleTabs(this.doc, this.isVisible).length) return false;
      if (!leftAt) leftAt = now;
      if (now - leftAt < 800) return false;
      const panel = getActivePanel(this.doc, kind, this.isVisible);
      if (!panel && !switched && findKindTab(this.doc, kind, this.isVisible)) {
        switched = true;
        this.press(findKindTab(this.doc, kind, this.isVisible));
        return false;
      }
      return this.isJobConfirmedInList(job) && (accepted || now - start > 1500);
    }, "提交结果未确认。请核对网页记录，本页不会自动重试该问卷。", 45000);
  }

  async run() {
    assertState(!this.busy, "评教任务正在运行中。");
    this.busy = true;
    this.stopRequested = false;
    this.submitSent = false;
    let done = 0, people = 0, current = null;
    const skipped = [];

    try {
      this.guard();
      const { found, notices } = await this.scan();
      const jobs = [];
      for (const item of found) {
        if (this.unverified.has(item.key)) skipped.push(item.course + "（上次提交未确认，本页已跳过以防重复）");
        else if (this.completed.has(item.key)) skipped.push(item.course + "（本次会话已提交，已跳过）");
        else jobs.push(item);
      }
      assertState(jobs.length <= MAX_JOBS_PER_RUN, "单次待评数量异常（超过 " + MAX_JOBS_PER_RUN + "），已停止。");

      for (const job of jobs) {
        this.guard();
        current = job;
        this.submitSent = false;
        const kind = getKind(job.kindKey);
        const label = (done + 1) + " / " + jobs.length + "　" + job.course;
        this.onProgress({ stage: "job", title: label, detail: kind.title + " · " + job.names.length + " 人 · 正在打开问卷" });
        const form = await this.openJob(job);
        this.onProgress({ stage: "job", title: label, detail: "正在填写并核对「" + this.choice + "」" });
        const filled = await this.fillJob(form, job);
        this.onProgress({ stage: "job", title: label, detail: "已核对 " + filled.groupCount + " 个「" + this.choice + "」，正在提交" });
        await this.submitJob(form, job, filled.submit);
        this.completed.add(job.key);
        this.submitSent = false;
        done += 1;
        people += job.names.length;
        current = null;
        this.onProgress({ stage: "done-item", title: label, detail: "已确认提交（累计 " + done + " 份 / " + people + " 人次）" });
        if (done < jobs.length) await this.sleep(400);
      }

      const allNotices = [...notices, ...skipped];
      const summary = "共确认提交 " + done + " 份 · " + people + " 人次" + (this.completed.size > done ? "（含此前已提交 " + this.completed.size + " 份）" : "");
      const result = { status: allNotices.length ? "partial" : "done", done, people, notices: allNotices, summary };
      this.onProgress({ stage: "finished", title: allNotices.length ? "处理结束，部分项目需核对" : (done || this.completed.size ? "全部待评问卷已提交" : "没有待评问卷"), detail: [summary, ...allNotices].join("\n"), result });
      return result;
    } catch (error) {
      const message = (error && error.message) || String(error);
      if (this.submitSent && current && !this.completed.has(current.key)) this.unverified.add(current.key);
      const detail = [current ? current.course : "", message,
        this.submitSent && current ? "这份问卷已点击提交但结果未确认，本页已将其锁定以防重复提交。" : ""].filter(Boolean).join("：");
      const result = { status: this.stopRequested ? "stopped" : "error", done, people, error: message, detail };
      this.onProgress({ stage: result.status, title: result.status === "stopped" ? "已停止" : "运行已停止", detail, result });
      return result;
    } finally {
      this.busy = false;
      this.submitSent = false;
    }
  }
}

export { FORM_SELECTOR };
