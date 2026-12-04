let authMode = "login";
const $ = (id) => document.getElementById(id);

function setAuthMode(m) {
  authMode = m;
  document.querySelectorAll(".tab").forEach((b) => {
    b.classList.toggle("active", b.dataset.auth === m);
  });
  $("authSubmit").textContent = m === "login" ? "เข้าสู่ระบบ" : "สมัครสมาชิก";
  $("password").autocomplete = m === "login" ? "current-password" : "new-password";
  $("authError").textContent = "";
}

document.querySelectorAll(".tab").forEach((b) => {
  b.onclick = () => setAuthMode(b.dataset.auth);
});

$("authForm").onsubmit = async (e) => {
  e.preventDefault();
  $("authError").textContent = "";
  try {
    const r = await fetch("/api/" + authMode, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        username: $("username").value,
        password: $("password").value
      })
    });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || "เกิดข้อผิดพลาด");
    sessionStorage.removeItem("sh_login_bounce");
    window.location.replace("/");
  } catch (err) {
    $("authError").textContent = err.message;
  }
};


fetch("/api/me", { credentials: "include" })
  .then((r) => {
    if (!r.ok) return null;
    return r.json();
  })
  .then((d) => {
    if (d && d.user) {
      // ป้องกันการเด้งวนลูปกับหน้าเกม
      const lastBounce = Number(sessionStorage.getItem("sh_login_bounce") || 0);
      if (Date.now() - lastBounce > 3000) {
        sessionStorage.setItem("sh_login_bounce", Date.now());
        sessionStorage.removeItem("sh_login_bounce");
    window.location.replace("/");
      }
    }
  })
  .catch(() => {});
