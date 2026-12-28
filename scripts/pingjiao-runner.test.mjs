import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import { CHOICE_LABELS, KINDS } from "../src/pingjiao-core.js";
import { MAX_COMMENT_LENGTH, PingjiaoRunner } from "../src/pingjiao-runner.js";

const alwaysVisible = el => Boolean(el && el.isConnected !== false && !el.hidden && el.getAttribute("data-hidden") !== "1");

function createSimulatedPage() {
  const { window, document } = parseHTML(`<!doctype html><html><body>
    <div class="ckdwpj" id="tabs-root">
      <div role="tab" id="tabName-content-1" aria-selected="true" class="jqx-tabs-title-selected-top"><span class="jqx-tabs-titleContentWrapper">期末评教（2）</span></div>
      <div role="tab" id="tabName-content-2" aria-selected="false"><span class="jqx-tabs-titleContentWrapper">助教评教（1）</span></div>
      <div role="tabpanel" class="tab-content-1"></div>
      <div role="tabpanel" class="tab-content-2"></div>
    </div>
    <div id="dialogs"></div>
  </body></html>`);

  const location = { origin: "https://ehallapp.nju.edu.cn", pathname: "/jwapp/sys/wspjyyapp/*default/index.do", hash: "#/xspj" };
  const state = {
    activeTab: 1,
    finalTotal: 2,
    assistantTotal: 1,
    openJob: null,
    submittedCourses: [],
    recommendShown: 0,
    assistantPromptShown: 0,
    skipConfirmDialog: false,
    neverSucceedSubmit: false,
    dirtyDraftCourse: "",
    preselectWrongCourse: ""
  };

  const cardsByKind = {
    final: [
      { jxbid: "JXB-F1", wjdm: "WJ-F", wjmc: "理论课程评估问卷", course: "0001--线性代数", names: ["张老师"], action: "xspj立即评教" },
      { jxbid: "JXB-F2", wjdm: "WJ-F", wjmc: "理论课程评估问卷", course: "0002--大学英语", names: ["李老师", "王老师"], action: "xspj立即评教" }
    ],
    assistant: [
      { jxbid: "JXB-A1", wjdm: "WJ-A", wjmc: "助教评价问卷", course: "0001--线性代数", names: ["助教赵"], action: "zjpj立即评教" }
    ]
  };
  const doneSet = new Set();

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  function renderTabs() {
    document.querySelector('[role="tab"]#tabName-content-1 span').textContent = "期末评教（" + state.finalTotal + "）";
    document.querySelector('[role="tab"]#tabName-content-2 span').textContent = "助教评教（" + state.assistantTotal + "）";
    for (const idx of [1, 2]) {
      const tab = document.getElementById("tabName-content-" + idx);
      const active = idx === state.activeTab && !state.openJob;
      tab.setAttribute("aria-selected", active ? "true" : "false");
      tab.className = active ? "jqx-tabs-title-selected-top" : "";
      const panel = document.querySelector(".tab-content-" + idx);
      panel.setAttribute("data-hidden", idx === state.activeTab && !state.openJob ? "0" : "1");
    }
  }

  function renderCards() {
    for (const [idx, key] of [[1, "final"], [2, "assistant"]]) {
      const panel = document.querySelector(".tab-content-" + idx);
      panel.replaceChildren();
      cardsByKind[key].forEach(cardInfo => {
        const card = el("div", "pj-card");
        card.setAttribute("data-hidden", "0");
        const finished = doneSet.has(cardInfo.jxbid);
        card.innerHTML = `<div class="title"><span class="bh-tag">${finished ? "已参加" : "待参加"}</span></div><div class="bpjs">${cardInfo.course}</div>`;
        if (!finished) {
          const btn = el("a", "card-btn", "立即评教");
          btn.setAttribute("data-action", cardInfo.action);
          btn.dataset.action = cardInfo.action;
          btn.dataset.bpr = cardInfo.names.join(",");
          btn.dataset.jxbid = cardInfo.jxbid;
          btn.dataset.wjdm = cardInfo.wjdm;
          btn.dataset.wjmc = cardInfo.wjmc;
          btn.dataset.pcdm = "PC1";
          btn.click = () => openQuestionnaire(cardInfo);
          card.append(btn);
        }
        panel.append(card);
      });
    }
  }

  function renderDialogs() {
    document.getElementById("dialogs").replaceChildren();
  }

  function addDialog(text, buttons) {
    const box = el("div", "bh-modal");
    box.setAttribute("role", "dialog");
    box.setAttribute("data-hidden", "0");
    box.innerHTML = `<div class="bh-dialog-content">${text}</div>`;
    for (const label of buttons) {
      const b = el("button", "", label);
      b.click = () => labelHandlers[label] && labelHandlers[label](box);
      box.append(b);
    }
    document.getElementById("dialogs").append(box);
    return box;
  }

  function closeAllDialogs() {
    renderDialogs();
  }

  let labelHandlers = {};

  function showPostSubmitPrompts() {
    if (state.openJobKind === "final") {
      state.recommendShown += 1;
      const box = addDialog("推荐我最喜爱老师", []);
      const title = el("h3", "", "推荐我最喜爱老师");
      box.prepend(title);
      const skip = el("button", "", "暂不推荐");
      skip.click = () => {
        closeAllDialogs();
        showAssistantPrompt();
      };
      box.append(skip);
      return;
    }
    closeAllDialogs();
  }

  function showAssistantPrompt() {
    if (state.assistantTotal > 0) {
      state.assistantPromptShown += 1;
      const box = addDialog("该教学班存在助教教师还未评教，立即去评教吗?", ["暂时不评", "立即评教"]);
      const later = box.querySelectorAll("button")[0];
      later.click = () => closeAllDialogs();
      const nowBtn = box.querySelectorAll("button")[1];
      nowBtn.click = () => { closeAllDialogs(); };
      return;
    }
    closeAllDialogs();
  }

  function closeQuestionnaire() {
    const existing = document.querySelector("section.txwj");
    if (existing) existing.closest(".bh-paper-pile-dialog-container").remove();
    state.openJob = null;
    renderTabs();
    renderCards();
  }

  function openQuestionnaire(info) {
    closeAllDialogs();
    closeQuestionnaire();
    state.openJob = info;
    state.openJobKind = info.wjmc === "理论课程评估问卷" ? "final" : "assistant";
    const kind = KINDS.find(k => k.key === state.openJobKind);
    const wrapper = el("div", "bh-paper-pile-dialog-container");
    wrapper.setAttribute("data-hidden", "0");
    wrapper.innerHTML = `<span class="bh-paper-pile-closeIcon">×</span>
      <div class="bh-paper-pile-body">
        <div class="wj-div">${kind.formName}</div>
        <div class="timu-title">共 ${kind.questions.length + 1} 个题目</div>
        <section class="txwj"><div id="txwj-index-card"></div><footer class="saveBtn"><button data-action="提交">提交</button></footer></section>
      </div>`;
    wrapper.querySelector(".bh-paper-pile-closeIcon").click = () => closeQuestionnaire();
    const list = wrapper.querySelector("#txwj-index-card");
    [...kind.questions, kind.comment].forEach((title, index) => {
      const isComment = index === kind.questions.length;
      const q = el("div", "wjzb-card");
      q.innerHTML = `<div class="wjzb-card-title" data-x-wjdm="${info.wjdm}" data-x-sfbt="${isComment ? "0" : "1"}" data-x-zbmc="${index + 1}、${title}">${title}</div>`;
      for (const name of info.names) {
        const row = el("div", "wjzb-card-jskc");
        row.innerHTML = `<div class="sc-panel-kc">${info.course.split("--").slice(1).join("--")}</div><div class="sc-panel-js" data-x-jxbid="${info.jxbid}">${name}</div>` +
          (isComment ? "<textarea></textarea>" : CHOICE_LABELS.map(label => `<label><input type="radio" name="g-${index}-${name}" data-x-dafxsm="${label}"><span>${label}</span></label>`).join(""));
        row.querySelectorAll('input[type="radio"]').forEach(radio => {
          radio.click = () => {
            const groupName = radio.getAttribute("name");
            row.querySelectorAll(`input[type="radio"][name="${groupName}"]`).forEach(r => { r.checked = r === radio; });
          };
        });
        if (state.preselectWrongCourse === info.course && index === 0 && name === info.names[0]) {
          row.querySelectorAll('input[type="radio"]')[1].checked = true;
        }
        if (state.dirtyDraftCourse === info.course && isComment) {
          row.querySelector("textarea").value = "我已经写好的评语";
        }
        q.append(row);
      }
      list.append(q);
    });
    wrapper.querySelector('footer.saveBtn button').click = () => {
      state.submittedCourses.push(info.jxbid);
      if (state.neverSucceedSubmit) {
        addDialog("系统繁忙，请稍后再试", ["关闭"]).querySelector("button").click = closeAllDialogs;
        return;
      }
      doneSet.add(info.jxbid);
      if (info.wjmc === "理论课程评估问卷") state.finalTotal = Math.max(0, state.finalTotal - info.names.length);
      else state.assistantTotal = Math.max(0, state.assistantTotal - info.names.length);
      const afterSuccess = () => {
        closeAllDialogs();
        closeQuestionnaire();
        showPostSubmitPrompts();
      };
      if (state.skipConfirmDialog) {
        afterSuccess();
        return;
      }
      labelHandlers = {
        "确认提交": () => {
          closeAllDialogs();
          labelHandlers = {
            "知道了": afterSuccess
          };
          addDialog("提交成功", ["知道了"]);
        }
      };
      addDialog("评教提交后将无法修改，确认提交？", ["取消", "确认提交"]);
      const cancel = document.getElementById("dialogs").querySelectorAll("button")[0];
      cancel.click = closeAllDialogs;
    };
    document.body.append(wrapper);
    renderTabs();
  }

  for (const [idx, kindKey] of [[1, "final"], [2, "assistant"]]) {
    const tab = document.getElementById("tabName-content-" + idx);
    tab.click = () => { state.activeTab = idx; renderTabs(); renderCards(); };
    const wrapperSpan = tab.querySelector("span");
    wrapperSpan.click = tab.click;
  }

  renderTabs();
  renderCards();

  let fakeNow = 10000;
  const sleep = ms => { fakeNow += ms; return Promise.resolve(); };
  const now = () => fakeNow;

  function markServerDone(jxbid) {
    if (doneSet.has(jxbid)) return;
    doneSet.add(jxbid);
    if (jxbid.startsWith("JXB-F")) state.finalTotal = Math.max(0, state.finalTotal - (jxbid === "JXB-F2" ? 2 : 1));
    else state.assistantTotal = Math.max(0, state.assistantTotal - 1);
    renderCards();
  }

  return { window, document, location, state, sleep, now, closeQuestionnaire, addDialog, doneSet, markServerDone };
}

function createRunner(sim, extra = {}) {
  const events = [];
  const runner = new PingjiaoRunner({
    doc: sim.document,
    win: sim.window,
    locationLike: () => sim.location,
    sleep: sim.sleep,
    now: sim.now,
    isVisible: alwaysVisible,
    onProgress: event => events.push(event),
    ...extra
  });
  return { runner, events };
}

test("submits final (multi-teacher) and assistant questionnaires through dialogs", async () => {
  const sim = createSimulatedPage();
  const { runner } = createRunner(sim);
  const result = await runner.run();
  assert.equal(result.status, "done");
  assert.equal(result.done, 3);
  assert.equal(result.people, 4);
  assert.deepEqual(sim.state.submittedCourses, ["JXB-F1", "JXB-F2", "JXB-A1"]);
  assert.ok(sim.state.recommendShown >= 1);
  assert.equal(sim.document.querySelector("section.txwj"), null);
});

test("handles submit without confirmation dialog and custom choice/comment", async () => {
  const sim = createSimulatedPage();
  sim.state.skipConfirmDialog = true;
  const { runner } = createRunner(sim, { choice: "较好", comment: "老师讲得清楚，助教回复及时" });
  const result = await runner.run();
  assert.equal(result.status, "done");
  assert.equal(result.done, 3);
});

test("locks unverified submissions to prevent duplicate retries on the same page", async () => {
  const sim = createSimulatedPage();
  sim.state.neverSucceedSubmit = true;
  const { runner } = createRunner(sim);
  const first = await runner.run();
  assert.equal(first.status, "error");
  assert.equal(first.done, 0);
  assert.equal(sim.state.submittedCourses.length, 1);
  assert.equal(runner.unverified.size, 1);
  sim.document.getElementById("dialogs").replaceChildren();

  sim.state.neverSucceedSubmit = false;
  await runner.run();
  assert.deepEqual(sim.state.submittedCourses, ["JXB-F1", "JXB-F2", "JXB-A1"]);
  const third = await runner.run();
  assert.equal(third.status, "partial");
  assert.equal(third.done, 0);
  assert.deepEqual(sim.state.submittedCourses, ["JXB-F1", "JXB-F2", "JXB-A1"]);
});

test("refuses to overwrite existing comments or pre-selected different answers", async () => {
  const sim1 = createSimulatedPage();
  sim1.state.dirtyDraftCourse = "0001--线性代数";
  const { runner: r1 } = createRunner(sim1);
  const res1 = await r1.run();
  assert.equal(res1.status, "error");
  assert.match(res1.error, /已有评语/);
  assert.equal(sim1.state.submittedCourses.length, 0);

  const sim2 = createSimulatedPage();
  sim2.state.preselectWrongCourse = "0001--线性代数";
  const { runner: r2 } = createRunner(sim2);
  const res2 = await r2.run();
  assert.equal(res2.status, "error");
  assert.match(res2.error, /已有其他答案/);
  assert.equal(sim2.state.submittedCourses.length, 0);
});

test("stops cleanly on manual stop or route change", async () => {
  const sim = createSimulatedPage();
  const { runner } = createRunner(sim, {
    sleep: ms => {
      if (ms === 900 && runner.busy) runner.requestStop();
      return sim.sleep(ms);
    }
  });
  const result = await runner.run();
  assert.equal(result.status, "stopped");
  assert.equal(sim.state.submittedCourses.length, 0);

  const sim2 = createSimulatedPage();
  const { runner: r2 } = createRunner(sim2, {
    sleep: ms => {
      if (ms === 900) sim2.location.hash = "#/other";
      return sim2.sleep(ms);
    }
  });
  const result2 = await r2.run();
  assert.equal(result2.status, "error");
  assert.match(result2.detail, /离开「待我评教」列表/);
  assert.equal(sim2.state.submittedCourses.length, 0);
});

test("does not touch unrelated warning dialogs after submit click", async () => {
  const sim = createSimulatedPage();
  sim.state.skipConfirmDialog = true;
  sim.state.neverSucceedSubmit = false;
  let clickedUnrelated = false;
  const { runner } = createRunner(sim, {
    sleep: ms => {
      if (runner.submitSent && !sim.document.querySelector(".bh-modal")) {
        const box = sim.addDialog("网络异常，是否退出评教？", ["退出评教", "确定"]);
        const btn = box.querySelectorAll("button")[0];
        btn.click = () => { clickedUnrelated = true; };
      }
      return sim.sleep(ms);
    }
  });
  const result = await runner.run();
  assert.equal(result.status, "error");
  assert.equal(clickedUnrelated, false);
});

test("rejects overly long comments and invalid choice labels before running", () => {
  const sim = createSimulatedPage();
  assert.throws(() => createRunner(sim, { comment: "长".repeat(MAX_COMMENT_LENGTH + 1) }), /评语长度/);
  assert.throws(() => createRunner(sim, { choice: "满分" }), /不支持的评分选项/);
});

test("rejects retry/ambiguous dialogs even with allowed confirm button text", async () => {
  for (const text of ["提交超时，是否重新提交？", "无法确认是否提交成功，是否再试一次？", "无法确定是否提交成功，是否再次提交？", "是否提交成功？", "提交失败，请重试"]) {
    const sim = createSimulatedPage();
    sim.state.neverSucceedSubmit = true;
    // Replace the mock form's submit outcome via wrapping press so the default mock dialog never appears:
    // runner clicks a synthetic proxy whose click handler ONLY opens the ambiguous dialog, then marks the real form submit count.
    let realSubmits = 0;
    let ambiguousClicks = 0;
    const { runner } = createRunner(sim, {
      sleep: ms => {
        if (runner.submitSent) {
          sim.state.neverSucceedSubmit = true;
          // Ensure no other dialogs are stacked
          if (!sim.document.querySelector(".bh-modal")) {
            const box = sim.addDialog(text, ["确定", "取消"]);
            box.querySelectorAll("button")[0].click = () => { ambiguousClicks += 1; };
          }
        }
        return sim.sleep(ms);
      }
    });
    const origPress = runner.press.bind(runner);
    runner.press = el => {
      if (el.tagName === "BUTTON" && el.textContent === "提交") {
        realSubmits += 1;
        el.click(); // triggers mock's neverSucceedSubmit dialog, immediately replaced above before polling
        sim.document.getElementById("dialogs").replaceChildren();
        const box = sim.addDialog(text, ["确定", "取消"]);
        box.querySelectorAll("button")[0].click = () => { ambiguousClicks += 1; };
        runner.submitSent = true;
        return;
      }
      return origPress(el);
    };
    const result = await runner.run();
    assert.equal(result.status, "error");
    assert.equal(realSubmits, 1, "must click real submit exactly once");
    assert.equal(ambiguousClicks, 0, "must never click ambiguous dialog button");
    assert.equal(runner.unverified.size, 1);
  }
});

test("stops if user restores radio or comment draft while filling", async () => {
  const sim = createSimulatedPage();
  let injected = false;
  const { runner } = createRunner(sim, {
    sleep: ms => {
      if (!injected && ms === 50 && runner.busy) {
        injected = true;
        const form = sim.document.querySelector("section.txwj");
        const radios = form.querySelectorAll('input[type="radio"]');
        radios[9 * 4 + 2].checked = true; // restore "一般" on a group already planned to pick "很好"
        const ta = form.querySelector("textarea");
        ta.value = "刚写了一半的草稿";
      }
      return sim.sleep(ms);
    }
  });
  const result = await runner.run();
  assert.equal(result.status, "error");
  assert.match(result.error, /其他答案|已有评语/);
  assert.equal(sim.state.submittedCourses.length, 0);
});

test("closeUnverifiedForm refuses to close a different course sharing teacher/wjdm", async () => {
  const sim = createSimulatedPage();
  sim.state.neverSucceedSubmit = true;
  const { runner } = createRunner(sim);
  const first = await runner.run();
  assert.equal(first.status, "error");
  assert.equal(runner.unverified.size, 1);

  // Simulate user manually opening another course taught by the same teacher with same wjdm
  sim.document.getElementById("dialogs").replaceChildren();
  const { findJobButton } = await import("../src/pingjiao-core.js");
  // open second final course (JXB-F2) manually
  const pendingBtn = Array.from(sim.document.querySelectorAll(".card-btn")).find(b => b.dataset.jxbid === "JXB-F2");
  pendingBtn.click();
  // give JXB-F2 the same teacher name as the unverified job to force collision scenario
  for (const el of sim.document.querySelectorAll(".sc-panel-js")) el.textContent = "张老师";
  const ta = sim.document.querySelector("textarea");
  ta.value = "第二门课的手写草稿";

  await runner.run();
  assert.equal(sim.document.querySelector("section.txwj").querySelector("textarea").value, "第二门课的手写草稿");
});

test("never clicks underlying confirm dialog when an input dialog is stacked above it", async () => {
  const { classifySubmitDialog } = await import("../src/pingjiao-runner.js");
  const sim = createSimulatedPage();
  let confirmClicks = 0;
  const bottom = sim.addDialog("提交后无法修改，确认提交？", ["确认提交"]);
  bottom.querySelector("button").click = () => { confirmClicks += 1; };
  const top = sim.addDialog("请填写补充说明后再提交", ["确定"]);
  top.innerHTML += "<input type='text' placeholder='补充说明'>";
  assert.equal(classifySubmitDialog(sim.document, alwaysVisible), null);
  assert.equal(confirmClicks, 0);
});

test("does not confirm a job from a same-name finished card when target card remains pending", async () => {
  const sim = createSimulatedPage();
  sim.state.neverSucceedSubmit = true;
  const { runner } = createRunner(sim);
  const res = await runner.run();
  assert.equal(res.status, "error");
  assert.equal(runner.completed.size, 0);
  assert.equal(runner.unverified.size, 1);
});

test("normalizes whitespace-only configured comment to empty", async () => {
  const sim = createSimulatedPage();
  const { runner } = createRunner(sim, { comment: "   \n  " });
  assert.equal(runner.comment, "");
  const result = await runner.run();
  assert.equal(result.status, "done");
});

test("accepts explicit success dialog shown AFTER form has already closed without prior confirm", async () => {
  const sim = createSimulatedPage();
  const { runner } = createRunner(sim);
  let delayedPending = 0;
  let pendingJxbid = "";
  let realSubmits = 0;
  const origPress = runner.press.bind(runner);
  runner.press = el => {
    if (el.tagName === "BUTTON" && el.textContent === "提交") {
      realSubmits += 1;
      const rows = el.closest("section.txwj").querySelectorAll(".sc-panel-js");
      const firstJxbid = rows[0].getAttribute("data-x-jxbid");
      pendingJxbid = firstJxbid;
      // Site closes form immediately without showing confirm dialog; server finishes slightly later
      sim.closeQuestionnaire();
      sim.document.getElementById("dialogs").replaceChildren();
      delayedPending = 2;
      runner.submitSent = true;
      return;
    }
    return origPress(el);
  };
  const origSleep = sim.sleep;
  runner.sleep = async ms => {
    if (runner.submitSent && delayedPending > 0) {
      delayedPending -= 1;
      if (delayedPending === 0) {
        sim.markServerDone(pendingJxbid);
        const box = sim.addDialog("提交成功", ["知道了"]);
        box.querySelector("button").click = () => sim.document.getElementById("dialogs").replaceChildren();
      }
    }
    return origSleep(ms);
  };
  const result = await runner.run();
  assert.equal(result.status, "done", JSON.stringify(result));
  assert.equal(result.done, 3);
  assert.equal(realSubmits, 3);
  assert.equal(runner.unverified.size, 0);
});
