export const EVALUATION_ORIGIN = "https://ehallapp.nju.edu.cn";
export const EVALUATION_PATH_PREFIX = "/jwapp/sys/wspjyyapp/";
export const EVALUATION_LIST_HASH = /^#\/xspj(?:[/?]|$)/;
export const CHOICE_LABELS = Object.freeze(["很好", "较好", "一般", "较差"]);
export const DEFAULT_CHOICE = "很好";
export const FORM_SELECTOR = "section.txwj";

export const KINDS = Object.freeze([
  Object.freeze({
    key: "final",
    title: "期末评教",
    action: "xspj立即评教",
    formName: "理论课程评估问卷",
    questions: Object.freeze([
      "精神饱满，有感染力",
      "言传身教，认真敬业",
      "语言表达清楚、准确",
      "有效利用上课时间，课堂教学内容充实",
      "通过交流了解我们的学习状况，并提供有效的指导",
      "能积极有效地利用各种教学辅助手段",
      "课程进度合理，教学详略得当，重点突出，思路清晰",
      "教师鼓励我们表达自己的思想",
      "教学生动，有新意，能激发我们的学习兴趣",
      "作业适当，起到巩固课堂学习的作用",
      "【总体评价】与其他课程/老师相比，本课程/老师属于"
    ]),
    comment: "你的评议意见(基于课程体验和收获，填写反馈或建议，帮助老师进一步改进教学)"
  }),
  Object.freeze({
    key: "assistant",
    title: "助教评教",
    action: "zjpj立即评教",
    formName: "助教评价问卷",
    questions: Object.freeze([
      "助教及时创建并维护课程讨论区/交流群，发布课程信息公告，更新教学资料，提供学习课件",
      "助教能够及时、准确且有耐心的回复同学们的学业问题",
      "助教能够主动了解学生的需求，并及时反馈给老师",
      "助教认真收集/批阅作业、实验报告、试卷并给予辅导答疑等",
      "助教能够提醒学生及时参与线上线下活动，完成作业和考试等",
      "【总体评价】与其他助教相比，本助教属于"
    ]),
    comment: "对本课程助教的具体意见和建议"
  })
]);

export function getKind(kindKey) {
  const kind = KINDS.find(item => item.key === kindKey);
  if (!kind) throw new Error("未知的评教分类：" + kindKey);
  return kind;
}

export function isEvaluationListPage(locationLike) {
  return Boolean(locationLike &&
    locationLike.origin === EVALUATION_ORIGIN &&
    typeof locationLike.pathname === "string" &&
    locationLike.pathname.startsWith(EVALUATION_PATH_PREFIX) &&
    EVALUATION_LIST_HASH.test(locationLike.hash || ""));
}

export function compact(value) {
  return String(value == null ? "" : value).replace(/\s+/g, "");
}

export function normalizeQuestion(value) {
  return compact(value)
    .replace(/^\d+[、.．]/, "")
    .replace(/^【总体评价】/, "")
    .replace(/[；;。]$/, "")
    .replace(/[（(]单选题[）)]$/, "")
    .replace(/[；;。]$/, "")
    .replace(/[\\/]/g, "/")
    .replace(/（/g, "(")
    .replace(/）/g, ")");
}

export function textOf(element) {
  return (element && element.textContent || "").trim();
}

export function defaultIsVisible(element, win) {
  if (!element || element.isConnected === false) return false;
  const doc = element.ownerDocument || (win && win.document);
  const view = (win && win.getComputedStyle ? win : doc && doc.defaultView);
  if (!view || typeof view.getComputedStyle !== "function") return true;
  const style = view.getComputedStyle(element);
  if (style.display === "none" || style.visibility === "hidden") return false;
  return typeof element.getClientRects !== "function" || element.getClientRects().length > 0;
}

export function isControlDisabled(element) {
  return !element || Boolean(element.disabled) ||
    element.getAttribute("disabled") !== null ||
    element.getAttribute("aria-disabled") === "true" ||
    element.classList.contains("disabled") ||
    element.classList.contains("bh-disabled");
}

function queryShown(root, selector, isVisible) {
  return Array.from(root.querySelectorAll(selector)).filter(isVisible);
}

function requireSingle(items, message) {
  if (items.length !== 1) throw new Error(message);
  return items[0];
}

function assertCondition(condition, message) {
  if (!condition) throw new Error(message);
}

export function visibleForms(doc, isVisible) {
  return queryShown(doc, FORM_SELECTOR, isVisible);
}

export function visibleTabs(doc, isVisible) {
  return queryShown(doc, '.ckdwpj [role="tab"]', isVisible);
}

export function findKindTab(doc, kind, isVisible) {
  return visibleTabs(doc, isVisible).find(tab => compact(textOf(tab)).startsWith(kind.title)) || null;
}

export function getTabTotal(doc, kind, isVisible) {
  const tab = findKindTab(doc, kind, isVisible);
  const match = tab && textOf(tab).match(/[（(]\s*(\d+)\s*[)）]/);
  return match ? Number(match[1]) : null;
}

export function getActivePanel(doc, kind, isVisible) {
  const tab = findKindTab(doc, kind, isVisible);
  if (!tab || visibleForms(doc, isVisible).length > 0) return null;
  const match = String(tab.id || "").match(/^tabName-content-(\d+)$/);
  if (!match) return null;
  const selected = tab.classList.contains("jqx-tabs-title-selected-top") ||
    tab.getAttribute("aria-selected") === "true";
  if (!selected) return null;
  const container = tab.closest(".ckdwpj");
  if (!container) return null;
  const panels = queryShown(container, '[role="tabpanel"].tab-content-' + match[1], isVisible);
  return panels.length === 1 ? panels[0] : null;
}

export function isCategoryLoaded(doc, kind, panel, isVisible) {
  if (!panel) return false;
  const total = getTabTotal(doc, kind, isVisible);
  const cardCount = queryShown(panel, ".pj-card", isVisible).length;
  if (total != null && total > 0) return cardCount >= total;
  if (cardCount > 0) return true;
  return total === 0 || /暂无数据|暂无.*评教|没有.*问卷/.test(textOf(panel));
}

export function isFinishedStatus(status) {
  return /^已(?:完成|参加|提交|参评|评教|评价|评估|评)(?:$|[\s（(])/.test(String(status || "").trim());
}

function parseTeacherNames(raw) {
  return String(raw || "").split(/[,，、]/).map(name => name.trim()).filter(Boolean);
}

export function readCategoryCards(doc, kind, isVisible = element => defaultIsVisible(element, doc.defaultView)) {
  const panel = getActivePanel(doc, kind, isVisible);
  assertCondition(isCategoryLoaded(doc, kind, panel, isVisible), kind.title + "课程列表尚未加载完成。");
  const pending = [];
  const unknown = [];
  const seenKeys = new Set();
  const cards = queryShown(panel, ".pj-card", isVisible);

  for (const card of cards) {
    const status = textOf(card.querySelector(".title .bh-tag"));
    const rawTitle = textOf(card.querySelector(".bpjs"));
    const course = rawTitle.split("--").slice(1).join("--").trim() || rawTitle;
    const buttons = queryShown(card, ".card-btn", isVisible).filter(button =>
      button.getAttribute("data-action") === kind.action && compact(textOf(button)) === "立即评教");

    if (status === "待参加" && buttons.length > 1) {
      throw new Error((course || "未命名课程") + " 存在多个「立即评教」入口，已停止。");
    }
    if (status !== "待参加" || buttons.length !== 1) {
      if (!isFinishedStatus(status)) {
        unknown.push((course || "未命名课程") + "（" + (status || "状态不明") + "）");
      }
      continue;
    }

    const dataset = buttons[0].dataset || {};
    const names = parseTeacherNames(dataset.bpr);
    const uniqueNames = new Set(names);
    if (!course || !dataset.jxbid || !dataset.wjdm ||
        names.length === 0 || uniqueNames.size !== names.length ||
        dataset.wjmc !== kind.formName) {
      unknown.push((course || "未命名课程") + "（需手动核对）");
      continue;
    }

    const key = JSON.stringify([
      kind.action, dataset.pcdm || "", dataset.jxbid, dataset.wjdm, course, [...names].sort()
    ]);
    assertCondition(!seenKeys.has(key), course + " 存在重复待评卡片，已停止。");
    seenKeys.add(key);
    pending.push({
      key, kindKey: kind.key, course, names: [...names],
      jxbid: dataset.jxbid, wjdm: dataset.wjdm, pcdm: dataset.pcdm || ""
    });
  }

  return { pending, unknown, total: getTabTotal(doc, kind, isVisible), cardCount: cards.length };
}

export function findJobButton(doc, job, isVisible = element => defaultIsVisible(element, doc.defaultView)) {
  const kind = getKind(job.kindKey);
  const { pending } = readCategoryCards(doc, kind, isVisible);
  const matches = pending.filter(item => item.key === job.key);
  assertCondition(matches.length === 1, "课程「" + job.course + "」已不在待参加列表，请重新读取。");
  const target = matches[0];
  const panel = getActivePanel(doc, kind, isVisible);
  const buttons = [];
  for (const card of queryShown(panel, ".pj-card", isVisible)) {
    for (const button of queryShown(card, ".card-btn", isVisible)) {
      if (button.dataset.jxbid === target.jxbid && button.dataset.wjdm === target.wjdm &&
          button.getAttribute("data-action") === kind.action && compact(textOf(button)) === "立即评教") {
        buttons.push(button);
      }
    }
  }
  return requireSingle(buttons, "未找到课程「" + job.course + "」唯一的评教入口。");
}

export function inspectQuestionnaire(doc, form, job, options = {}) {
  const isVisible = options.isVisible || (element => defaultIsVisible(element, doc.defaultView));
  const choice = options.choice || DEFAULT_CHOICE;
  const comment = typeof options.comment === "string" ? options.comment : "";
  const verifyFilled = Boolean(options.verifyFilled);
  const kind = getKind(job.kindKey);

  assertCondition(CHOICE_LABELS.includes(choice), "不支持的评分选项：" + choice);

  const body = form.closest(".bh-paper-pile-body");
  assertCondition(body && textOf(body.querySelector(".wj-div")) === kind.formName, "问卷标题与任务不匹配。");
  const countMatch = compact(textOf(body.querySelector(".timu-title"))).match(/共(\d+)个题目/);
  const questionCards = queryShown(form, "#txwj-index-card .wjzb-card", isVisible);
  const expectedTitles = [...kind.questions, kind.comment].map(normalizeQuestion);

  assertCondition(Boolean(countMatch) && Number(countMatch[1]) === expectedTitles.length &&
    questionCards.length === expectedTitles.length, "题数变动或问卷尚未加载完整。");

  const seenTitles = new Set();
  const groups = new Set();
  const radioSteps = [];
  const commentSteps = [];

  for (const card of questionCards) {
    const header = card.querySelector(".wjzb-card-title");
    assertCondition(header && header.getAttribute("data-x-wjdm") === job.wjdm, "问卷编号不符。");
    const titleIndex = expectedTitles.indexOf(normalizeQuestion(header.getAttribute("data-x-zbmc") || textOf(header)));
    assertCondition(titleIndex >= 0 && !seenTitles.has(titleIndex), "未识别或重复的题目：" + textOf(header).slice(0, 46));
    seenTitles.add(titleIndex);

    const isComment = titleIndex === kind.questions.length;
    assertCondition(header.getAttribute("data-x-sfbt") === (isComment ? "0" : "1"), "题目必填要求有变，请手动核对。");

    const rows = queryShown(card, ".wjzb-card-jskc", isVisible);
    assertCondition(rows.length === job.names.length, "问卷人数与课程卡片不符。");
    const matchedNames = new Set();

    for (const row of rows) {
      const teacherEl = row.querySelector(".sc-panel-js");
      const teacherName = textOf(teacherEl);
      const reason = teacherName + " 的第 " + (titleIndex + 1) + " 题";
      assertCondition(job.names.includes(teacherName) && !matchedNames.has(teacherName) &&
        teacherEl.getAttribute("data-x-jxbid") === job.jxbid &&
        compact(textOf(row.querySelector(".sc-panel-kc"))) === compact(job.course),
      "课程或教师不符：" + teacherName);
      matchedNames.add(teacherName);

      if (isComment) {
        const field = requireSingle(queryShown(row, "textarea", isVisible), reason + " 评语框异常。");
        const current = String(field.value || "");
        if (verifyFilled) {
          assertCondition(current === comment, reason + " 评语内容不一致。");
        } else {
          assertCondition(current === "", reason + " 已有评语，为避免覆盖已停止。");
          if (comment.trim()) commentSteps.push({ field, value: comment, teacher: teacherName });
        }
        continue;
      }

      const allRadios = Array.from(row.querySelectorAll('input[type="radio"]'));
      const radios = allRadios.filter(isVisible);
      assertCondition(radios.length === CHOICE_LABELS.length, reason + " 选项数量有变。");
      const group = radios[0].name;
      assertCondition(group && !groups.has(group) && radios.every(radio => !radio.disabled && radio.name === group),
        reason + " 的单选分组异常。");
      for (const label of CHOICE_LABELS) {
        const matching = radios.filter(radio => {
          const optionText = radio.getAttribute("data-x-dafxsm") || textOf(radio.closest("label"));
          return compact(optionText) === label;
        });
        assertCondition(matching.length === 1, reason + " 缺少唯一选项「" + label + "」。");
      }
      groups.add(group);
      const target = radios.find(radio => {
        const optionText = radio.getAttribute("data-x-dafxsm") || textOf(radio.closest("label"));
        return compact(optionText) === choice;
      });
      const checkedOther = allRadios.some(radio => radio.checked && radio !== target);
      assertCondition(!checkedOther && (!verifyFilled || target.checked),
        reason + (verifyFilled ? " 未成功选中目标选项。" : " 已有其他答案，未改动。"));
      if (!target.checked) radioSteps.push({ radio: target, teacher: teacherName, questionIndex: titleIndex });
    }
  }

  const submit = requireSingle(
    queryShown(form, 'footer.saveBtn [data-action="提交"]', isVisible).filter(el => textOf(el) === "提交" && !isControlDisabled(el)),
    "未找到可用的唯一提交按钮。"
  );

  return {
    radioSteps,
    commentSteps,
    submit,
    groupCount: groups.size,
    choice
  };
}
