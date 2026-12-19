(function () {
  "use strict";

  var DEFAULT_SETTINGS = {
    studentId: "",
    password: "",
    autoFill: true,
    autoCaptcha: true,
    autoLogin: true
  };

  var form = document.querySelector("#settings-form");
  var status = document.querySelector("#save-status");
  var fields = {
    studentId: document.querySelector("#student-id"),
    password: document.querySelector("#password"),
    autoFill: document.querySelector("#auto-fill"),
    autoCaptcha: document.querySelector("#auto-captcha"),
    autoLogin: document.querySelector("#auto-login")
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
      autoLogin: fields.autoLogin.checked
    };
  }

  function fillForm(settings) {
    fields.studentId.value = settings.studentId || "";
    fields.password.value = settings.password || "";
    fields.autoFill.checked = Boolean(settings.autoFill);
    fields.autoCaptcha.checked = Boolean(settings.autoCaptcha);
    fields.autoLogin.checked = settings.autoLogin !== false;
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
    chrome.storage.local.set(readForm(), function () {
      setStatus(chrome.runtime.lastError ? "保存失败，请重试" : "已保存");
    });
  });

  document.querySelector("#open-login").addEventListener("click", function () {
    chrome.tabs.create({ url: "https://authserver.nju.edu.cn/authserver/login" });
  });
})();
