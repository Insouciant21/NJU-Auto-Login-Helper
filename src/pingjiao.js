import { mountPingjiaoUI } from "./pingjiao-ui.js";

function init() {
  mountPingjiaoUI();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init, { once: true });
} else {
  init();
}
