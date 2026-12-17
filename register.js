"use strict";

const RegisterForm = document.getElementById("RegisterForm");
const RegUsernameInput = document.getElementById("RegUsernameInput");
const RegEmailInput = document.getElementById("RegEmailInput");
const RegPassInput = document.getElementById("RegPassInput");
const RegPassVis = document.getElementById("RegPassVis");
const RegConfirmInput = document.getElementById("RegConfirmInput");
const RegConfirmVis = document.getElementById("RegConfirmVis");
const RegMsg = document.getElementById("RegMsg");

// Password visibility. Each eye button is part of the page markup; its SVG
// comes from common.js (one icon for every password field) and
// setupPasswordToggle keeps aria-pressed, the icon and the label in agreement
// with the field.
if (RegPassVis) RegPassVis.innerHTML = PASSWORD_EYE_ICON_SVG;
if (RegConfirmVis) RegConfirmVis.innerHTML = PASSWORD_EYE_ICON_SVG;
const passwordToggles = [
  setupPasswordToggle(RegPassVis, RegPassInput),
  setupPasswordToggle(RegConfirmVis, RegConfirmInput),
].filter(Boolean);
// The eye labels follow each field's state and are not marked up with i18n, so
// a language switch re-translates them here.
onLangChange(() => {
  for (const toggle of passwordToggles) toggle.sync();
});

function setMessage(text, isError) {
  if (!RegMsg) return;
  RegMsg.textContent = text || "";
  RegMsg.className = "msg " + (isError ? "error" : "success");
  if (!text) RegMsg.className = "msg";
}

async function doRegister() {
  const username = RegUsernameInput.value.trim();
  const email = RegEmailInput.value.trim();
  const password = RegPassInput.value;
  const confirm = RegConfirmInput.value;

  if (!username || !password) {
    setMessage(t("register.enterCredentials"), true);
    return;
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    setMessage(t("register.enterEmail"), true);
    return;
  }
  if (password.length < 6) {
    setMessage(t("register.passwordTooShort"), true);
    return;
  }
  if (password !== confirm) {
    setMessage(t("register.passwordMismatch"), true);
    return;
  }

  try {
    const res = await fetch(API_BASE + "/userreg", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, email, password }),
    });

    const data = await res.json().catch(() => ({}));

    if (!res.ok) {
      setMessage(data.error || t("register.failed"), true);
      return;
    }

    setMessage(t("register.success"), false);
    RegisterForm.reset();
  } catch (err) {
    console.error(err);
    setMessage(t("server.error"), true);
  }
}

RegisterForm.addEventListener("submit", (e) => {
  e.preventDefault();
  doRegister();
});
