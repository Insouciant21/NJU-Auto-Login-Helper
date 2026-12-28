(function () {
  "use strict";

  var DEFAULT_SETTINGS = {
    studentId: "",
    password: "",
    autoFill: true,
    autoCaptcha: true,
    autoLogin: true,
    pingjiaoAutoStart: false
  };

  var form = document.querySelector("#settings-form");
  var status = document.querySelector("#save-status");
  var fields = {
    studentId: document.querySelector("#student-id"),
    password: document.querySelector("#password"),
    autoFill: document.querySelector("#auto-fill"),
    autoCaptcha: document.querySelector("#auto-captcha"),
    autoLogin: document.querySelector("#auto-login"),
    pingjiaoAutoStart: document.querySelector("#pingjiao-auto-start")
  };

  function setStatus(text) {
    status.textContent = text;
    window.setTimeout(function () {
      if (status.textContent === text) status.textContent = "";
    }, 2600);
  }

  function readForm() {
    return {
      studentId: fields.studentId.value.trim(),
      password: fields.password.value,
      autoFill: fields.autoFill.checked,
      autoCaptcha: fields.autoCaptcha.checked,
      autoLogin: fields.autoLogin.checked,
      pingjiaoAutoStart: fields.pingjiaoAutoStart.checked
    };
  }

  function fillForm(settings) {
    fields.studentId.value = settings.studentId || "";
    fields.password.value = settings.password || "";
    fields.autoFill.checked = Boolean(settings.autoFill);
    fields.autoCaptcha.checked = Boolean(settings.autoCaptcha);
    fields.autoLogin.checked = settings.autoLogin !== false;
    fields.pingjiaoAutoStart.checked = Boolean(settings.pingjiaoAutoStart);
  }

  var autoStartDirty = false;
  fields.pingjiaoAutoStart.addEventListener("change", function () {
    autoStartDirty = true;
    chrome.storage.local.set({ pingjiaoAutoStart: fields.pingjiaoAutoStart.checked }, function () {
      if (chrome.runtime.lastError) {
        autoStartDirty = false;
        setStatus("评教开关保存失败，请重试");
        return;
      }
      autoStartDirty = false;
      setStatus("已自动保存评教设置");
    });
  });

  if (chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener(function (changes, area) {
      if (area !== "local" || !Object.prototype.hasOwnProperty.call(changes, "pingjiaoAutoStart") || autoStartDirty) return;
      fields.pingjiaoAutoStart.checked = Boolean(changes.pingjiaoAutoStart.newValue);
    });
  }

  chrome.storage.local.get(DEFAULT_SETTINGS, function (settings) {
    if (chrome.runtime.lastError) {
      setStatus("读取设置失败，请重新打开");
      return;
    }
    fillForm(settings);
  });

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    var data = readForm();
    // pingjiaoAutoStart is saved immediately on change; never write a stale unchecked/checked value on login save.
    delete data.pingjiaoAutoStart;
    chrome.storage.local.set(data, function () {
      setStatus(chrome.runtime.lastError ? "保存失败，请重试" : "已保存");
    });
  });

  document.querySelector("#open-login").addEventListener("click", function () {
    chrome.tabs.create({ url: "https://authserver.nju.edu.cn/authserver/login" });
  });

  document.querySelector("#open-pingjiao").addEventListener("click", function () {
    chrome.tabs.create({ url: "https://ehallapp.nju.edu.cn/jwapp/sys/wspjyyapp/*default/index.do#/xspj" });
  });
})();
