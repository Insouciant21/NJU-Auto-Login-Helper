import assert from "node:assert/strict";
import { test } from "node:test";
import { parseHTML } from "linkedom";
import {
  CHOICE_LABELS,
  KINDS,
  getKind,
  inspectQuestionnaire,
  isEvaluationListPage,
  isFinishedStatus,
  normalizeQuestion,
  readCategoryCards
} from "../src/pingjiao-core.js";

const alwaysVisible = () => true;

function makeListDoc({ finalCount = 2, assistantCount = 1 } = {}) {
  const { document } = parseHTML("<!doctype html><html><body><div class='ckdwpj'></div></body></html>");
  const container = document.querySelector(".ckdwpj");
  KINDS.forEach((kind, index) => {
    const count = index === 0 ? finalCount : assistantCount;
    const tab = document.createElement("div");
    tab.setAttribute("role", "tab");
    tab.id = "tabName-content-" + (index + 1);
    if (index === 0) {
      tab.className = "jqx-tabs-title-selected-top";
      tab.setAttribute("aria-selected", "true");
    }
    tab.textContent = kind.title + "（" + count + "）";
    const panel = document.createElement("div");
    panel.setAttribute("role", "tabpanel");
    panel.className = "tab-content-" + (index + 1);
    container.append(tab, panel);
  });
  return { document, container };
}

function documentCreate(doc, tag, className) {
  const el = doc.createElement(tag);
  if (className) el.className = className;
  return el;
}

function addCard(container, panelIndex, { status = "待参加", course = "0001--线性代数", action = "xspj立即评教", bpr = "张老师", jxbid = "JXB1", wjdm = "WJ1", wjmc = "理论课程评估问卷" } = {}) {
  const panel = container.querySelector(".tab-content-" + panelIndex);
  const card = documentCreate(panel.ownerDocument, "div", "pj-card");
  card.innerHTML = `
    <div class="title"><span class="bh-tag">${status}</span></div>
    <div class="bpjs">${course}</div>
    <a class="card-btn" data-action="${action}" data-bpr="${bpr}" data-jxbid="${jxbid}" data-wjdm="${wjdm}" data-wjmc="${wjmc}" data-pcdm="PC1">立即评教</a>
  `;
  panel.append(card);
  return card;
}

test("recognizes only the ehall evaluation list route", () => {
  assert.equal(isEvaluationListPage({
    origin: "https://ehallapp.nju.edu.cn",
    pathname: "/jwapp/sys/wspjyyapp/*default/index.do",
    hash: "#/xspj"
  }), true);
  assert.equal(isEvaluationListPage({
    origin: "https://ehallapp.nju.edu.cn",
    pathname: "/jwapp/sys/wspjyyapp/*default/index.do",
    hash: "#/xspj/detail"
  }), true);
  assert.equal(isEvaluationListPage({
    origin: "https://ehallapp.nju.edu.cn",
    pathname: "/jwapp/sys/otherapp/",
    hash: "#/xspj"
  }), false);
  assert.equal(isEvaluationListPage({
    origin: "https://authserver.nju.edu.cn",
    pathname: "/jwapp/sys/wspjyyapp/",
    hash: "#/xspj"
  }), false);
});

test("normalizes question labels and completion statuses", () => {
  assert.equal(
    normalizeQuestion("11、【总体评价】与其他课程/老师相比，本课程/老师属于（单选题）。"),
    normalizeQuestion(KINDS[0].questions[10])
  );
  assert.equal(normalizeQuestion("3. 助教能够及时、准确且有耐心的回复同学们的学业问题（单选题）"),
    normalizeQuestion(KINDS[1].questions[1]));
  assert.equal(isFinishedStatus("已完成"), true);
  assert.equal(isFinishedStatus("已参评"), true);
  assert.equal(isFinishedStatus("待参加"), false);
});

test("reads pending cards and separates unknown templates without failing", () => {
  const { document, container } = makeListDoc();
  addCard(container, 1);
  addCard(container, 1, { status: "已参加", course: "0002--高等数学", jxbid: "JXB2" });
  addCard(container, 1, { course: "0003--未知模板", wjmc: "其他问卷", jxbid: "JXB3" });
  const result = readCategoryCards(document, KINDS[0], alwaysVisible);
  assert.equal(result.pending.length, 1);
  assert.equal(result.pending[0].course, "线性代数");
  assert.deepEqual(Array.from(result.pending[0].names), ["张老师"]);
  assert.equal(result.unknown.length, 1);
  assert.match(result.unknown[0], /未知模板/);
});

test("fails closed on duplicate pending cards", () => {
  const { document, container } = makeListDoc();
  addCard(container, 1);
  addCard(container, 1);
  assert.throws(() => readCategoryCards(document, KINDS[0], alwaysVisible), /重复待评卡片/);
});

function buildForm(kind, { course = "线性代数", names = ["张老师"], wjdm = "WJ1", jxbid = "JXB1", titleOverride, optionCount = 4 } = {}) {
  const { document } = parseHTML("<!doctype html><html><body><div class='bh-paper-pile-body'></div></body></html>");
  const body = document.querySelector(".bh-paper-pile-body");
  body.innerHTML = `
    <div class="wj-div">${kind.formName}</div>
    <div class="timu-title">共 ${kind.questions.length + 1} 个题目</div>
    <section class="txwj">
      <div id="txwj-index-card"></div>
      <footer class="saveBtn"><button data-action="提交">提交</button></footer>
    </section>
  `;
  const list = body.querySelector("#txwj-index-card");
  const allTitles = [...kind.questions, kind.comment];
  allTitles.forEach((title, index) => {
    const isComment = index === kind.questions.length;
    const q = documentCreate(document, "div", "wjzb-card");
    const headerTitle = titleOverride && titleOverride.index === index ? titleOverride.title : `${index + 1}、${title}${isComment ? "" : "（单选题）"}`;
    q.innerHTML = `<div class="wjzb-card-title" data-x-wjdm="${wjdm}" data-x-sfbt="${isComment ? "0" : "1"}" data-x-zbmc="${headerTitle}">${headerTitle}</div>`;
    for (const name of names) {
      const row = documentCreate(document, "div", "wjzb-card-jskc");
      const controlHtml = isComment
        ? "<textarea></textarea>"
        : CHOICE_LABELS.slice(0, optionCount).map(label => `<label><input type="radio" name="g-${index}-${name}" data-x-dafxsm="${label}"><span>${label}</span></label>`).join("");
      row.innerHTML = `
        <div class="sc-panel-kc">${course}</div>
        <div class="sc-panel-js" data-x-jxbid="${jxbid}">${name}</div>
        ${controlHtml}
      `;
      q.append(row);
    }
    list.append(q);
  });
  return body.querySelector("section.txwj");
}

test("plans only unchecked target radios and verifies filled state", () => {
  const kind = getKind("final");
  const job = { kindKey: "final", course: "线性代数", names: ["张老师"], wjdm: "WJ1", jxbid: "JXB1" };
  const form = buildForm(kind);
  const first = inspectQuestionnaire(form.ownerDocument, form, job, { isVisible: alwaysVisible });
  assert.equal(first.radioSteps.length, 11);
  assert.equal(first.commentSteps.length, 0);
  assert.equal(first.groupCount, 11);

  for (const step of first.radioSteps) step.radio.checked = true;
  const verified = inspectQuestionnaire(form.ownerDocument, form, job, { isVisible: alwaysVisible, verifyFilled: true });
  assert.equal(verified.radioSteps.length, 0);
});

test("supports multiple teachers and custom comment without clobbering existing drafts", () => {
  const kind = getKind("assistant");
  const job = { kindKey: "assistant", course: "线性代数", names: ["助教甲", "助教乙"], wjdm: "WJ1", jxbid: "JXB1" };
  const form = buildForm(kind, { names: job.names });
  const result = inspectQuestionnaire(form.ownerDocument, form, job, { isVisible: alwaysVisible, choice: "较好", comment: "认真负责" });
  assert.equal(result.radioSteps.length, 12);
  assert.equal(result.commentSteps.length, 2);
  for (const step of result.commentSteps) step.field.value = step.value;
  for (const step of result.radioSteps) step.radio.checked = true;
  const verified = inspectQuestionnaire(form.ownerDocument, form, job, { isVisible: alwaysVisible, verifyFilled: true, choice: "较好", comment: "认真负责" });
  assert.equal(verified.radioSteps.length, 0);

  const dirtyForm = buildForm(kind, { names: job.names });
  dirtyForm.querySelector("textarea").value = "用户手写的草稿";
  assert.throws(() => inspectQuestionnaire(dirtyForm.ownerDocument, dirtyForm, job, { isVisible: alwaysVisible }),
    /已有评语/);
});

test("rejects altered titles, option sets, or pre-selected different answers", () => {
  const kind = getKind("final");
  const job = { kindKey: "final", course: "线性代数", names: ["张老师"], wjdm: "WJ1", jxbid: "JXB1" };
  const unknownTitle = buildForm(kind, { titleOverride: { index: 2, title: "全新的题目" } });
  assert.throws(() => inspectQuestionnaire(unknownTitle.ownerDocument, unknownTitle, job, { isVisible: alwaysVisible }), /未识别或重复/);

  const missingOption = buildForm(kind, { optionCount: 3 });
  assert.throws(() => inspectQuestionnaire(missingOption.ownerDocument, missingOption, job, { isVisible: alwaysVisible }), /选项数量有变/);

  const preCheckedTarget = buildForm(kind);
  preCheckedTarget.querySelectorAll('input[type="radio"]')[0].checked = true;
  assert.equal(inspectQuestionnaire(preCheckedTarget.ownerDocument, preCheckedTarget, job, { isVisible: alwaysVisible }).radioSteps.length, 10);

  const preCheckedOther = buildForm(kind);
  preCheckedOther.querySelectorAll('input[type="radio"]')[1].checked = true;
  assert.throws(() => inspectQuestionnaire(preCheckedOther.ownerDocument, preCheckedOther, job, { isVisible: alwaysVisible }), /已有其他答案/);
});

test("hardening: partial list loading, duplicate entry buttons, hidden radios, whitespace comments", () => {
  const { document, container } = makeListDoc({ finalCount: 2 });
  addCard(container, 1);
  assert.throws(() => readCategoryCards(document, KINDS[0], alwaysVisible), /尚未加载完成/);

  const { document: doc2, container: c2 } = makeListDoc({ finalCount: 1 });
  const first = addCard(c2, 1);
  const dupBtn = first.querySelector(".card-btn").cloneNode(true);
  first.append(dupBtn);
  assert.throws(() => readCategoryCards(doc2, KINDS[0], alwaysVisible), /多个「立即评教」入口/);

  const kind = getKind("final");
  const job = { kindKey: "final", course: "线性代数", names: ["张老师"], wjdm: "WJ1", jxbid: "JXB1" };
  const hiddenCheckedForm = buildForm(kind);
  const firstRow = hiddenCheckedForm.querySelector(".wjzb-card-jskc");
  const hiddenRadio = hiddenCheckedForm.ownerDocument.createElement("input");
  hiddenRadio.setAttribute("type", "radio");
  hiddenRadio.setAttribute("name", firstRow.querySelector("input").name);
  hiddenRadio.checked = true;
  firstRow.append(hiddenRadio);
  const visibleOnly = el => !el.hidden;
  hiddenRadio.hidden = true;
  assert.throws(() => inspectQuestionnaire(hiddenCheckedForm.ownerDocument, hiddenCheckedForm, job, { isVisible: visibleOnly }), /已有其他答案/);

  const whitespaceForm = buildForm(kind);
  whitespaceForm.querySelector("textarea").value = "   ";
  assert.throws(() => inspectQuestionnaire(whitespaceForm.ownerDocument, whitespaceForm, job, { isVisible: alwaysVisible }), /已有评语/);
});
