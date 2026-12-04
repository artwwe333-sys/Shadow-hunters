"use strict";

let authMode = "login";
const $ = (id) => document.getElementById(id);
const form = $("authForm");
const submit = $("authSubmit");

function setAuthMode(mode) {
  authMode = mode === "register" ? "register" : "login";
  document.querySelectorAll(".tab").forEach((button) => {
    const active = button.dataset.auth === authMode;
    button.classList.toggle("active", active);
    button.setAttribute("aria-selected", String(active));
  });
  submit.textContent = authMode === "login" ? "เข้าสู่ระบบ" : "สร้างบัญชีฮันเตอร์";
  $("password").autocomplete = authMode === "login" ? "current-password" : "new-password";
  $("authError").textContent = "";
}

document.querySelectorAll(".tab").forEach((button) => {
  button.addEventListener("click", () => setAuthMode(button.dataset.auth));
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const username = $("username").value.trim();
  const password = $("password").value;
  const error = $("authError");
  error.textContent = "";

  if (!/^[a-zA-Z0-9ก-๙_]{3,18}$/.test(username)) {
    error.textContent = "ชื่อผู้ใช้ต้องมี 3–18 ตัวอักษร ใช้ตัวอักษร ตัวเลข หรือ _";
    return;
  }
  if (password.length < 8 || password.length > 72) {
    error.textContent = "รหัสผ่านต้องมี 8–72 ตัวอักษร";
    return;
  }

  submit.disabled = true;
  submit.textContent = authMode === "login" ? "กำลังเข้าสู่ระบบ..." : "กำลังสร้างบัญชี...";
  try {
    const response = await fetch(`/api/${authMode}`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password })
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || "เกิดข้อผิดพลาด กรุณาลองอีกครั้ง");
    window.location.replace("/");
  } catch (err) {
    error.textContent = err.message || "ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้";
    submit.disabled = false;
    submit.textContent = authMode === "login" ? "เข้าสู่ระบบ" : "สร้างบัญชีฮันเตอร์";
  }
});

fetch("/api/me", { credentials: "same-origin" })
  .then((response) => response.ok ? response.json() : null)
  .then((payload) => {
    if (payload?.user) window.location.replace("/");
  })
  .catch(() => {});
