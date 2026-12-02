let authMode = "login", save = null, socket = null, gates = [], toastTimer = null, isBattling = false;
const $ = id => document.getElementById(id);

const DEFAULT_GATES = [
  { rank: "E", title: "E-Rank Gate", subtitle: "เกตระดับต่ำ · ถ้ำกอบลินและอสูรป่า", danger: "ปกติ", mult: 1.00, goldBase: 110, expBase: 25, gemBase: 2 },
  { rank: "D", title: "D-Rank Gate", subtitle: "เกตระดับกลางต่ำ · สุสานโบราณ", danger: "เฝ้าระวัง", mult: 1.35, goldBase: 170, expBase: 40, gemBase: 3 },
  { rank: "C", title: "C-Rank Gate", subtitle: "เกตระดับกลาง · รังอสูรเงา", danger: "อันตราย", mult: 1.80, goldBase: 250, expBase: 60, gemBase: 4 },
  { rank: "B", title: "B-Rank Gate", subtitle: "เกตระดับสูง · ป้อมอัศวินมืด", danger: "รุนแรง", mult: 2.40, goldBase: 360, expBase: 90, gemBase: 6 },
  { rank: "A", title: "A-Rank Gate", subtitle: "เกตระดับวิกฤต · หุบเหวมังกรเพลิง", danger: "วิกฤต", mult: 3.20, goldBase: 520, expBase: 130, gemBase: 8 },
  { rank: "S", title: "S-Rank / Red Gate", subtitle: "เกตระดับหายนะ · เกาะเจจู & ราชันอสูร", danger: "หายนะ (RED GATE)", mult: 4.30, goldBase: 800, expBase: 200, gemBase: 12 }
];

function domId(raw) {
  return String(raw ?? "").replace(/[^A-Za-z0-9_-]/g, "_");
}

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&",
    "<": "<",
    ">": ">",
    '"': """,
    "'": "'"
  }[c]));
}

// วาดตัวละครเป็นตัวจริง (Character Sprite SVG) ตาม theme
function renderCharacterSprite(theme, isEnemy = false) {
  const flip = isEnemy ? "transform: scaleX(-1);" : "";
  const palettes = {
    jinwoo:    { body: "#141829", trim: "#7c3aed", glow: "#a855f7", hair: "#1e1b4b", blade: "#c4b5fd" },
    igris:     { body: "#7f1d1d", trim: "#ef4444", glow: "#f87171", hair: "#dc2626", blade: "#fca5a5" },
    cha:       { body: "#f8fafc", trim: "#eab308", glow: "#fde047", hair: "#fef08a", blade: "#38bdf8" },
    beru:      { body: "#1e1b4b", trim: "#6366f1", glow: "#818cf8", hair: "#312e81", blade: "#c084fc" },
    dragon:    { body: "#450a0a", trim: "#f97316", glow: "#fb923c", hair: "#ea580c", blade: "#fdba74" },
    shadow:    { body: "#0f172a", trim: "#8b5cf6", glow: "#a78bfa", hair: "#1e1b4b", blade: "#a78bfa" },
    healer:    { body: "#ecfdf5", trim: "#10b981", glow: "#34d399", hair: "#065f46", blade: "#6ee7b7" },
    healer_ur: { body: "#f0fdf4", trim: "#22c55e", glow: "#4ade80", hair: "#facc15", blade: "#86efac" },
    bear:      { body: "#451a03", trim: "#d97706", glow: "#fbbf24", hair: "#78350f", blade: "#fcd34d" },
    goblin:    { body: "#14532d", trim: "#4ade80", glow: "#86efac", hair: "#166534", blade: "#cbd5e1" },
    brute:     { body: "#334155", trim: "#f43f5e", glow: "#fb7185", hair: "#475569", blade: "#94a3b8" },
    hunter_e:  { body: "#1e293b", trim: "#38bdf8", glow: "#7dd3fc", hair: "#334155", blade: "#e2e8f0" }
  };
  const p = palettes[theme] || palettes.hunter_e;

  return `
    <svg class="char-sprite" viewBox="0 0 80 86" width="68" height="74" style="${flip}filter:drop-shadow(0 0 8px ${p.glow}66);">
      <ellipse cx="40" cy="80" rx="22" ry="5" fill="rgba(0,0,0,0.45)"/>
      <path d="M24 44 L56 44 L62 76 L18 76 Z" fill="${p.body}" stroke="${p.trim}" stroke-width="2"/>
      <circle cx="40" cy="28" r="14" fill="#fde68a" stroke="${p.trim}" stroke-width="2"/>
      <path d="M25 26 Q40 8 55 26 Q48 18 40 20 Q32 18 25 26 Z" fill="${p.hair}"/>
      <circle cx="35" cy="29" r="2.2" fill="${p.glow}"/>
      <circle cx="46" cy="29" r="2.2" fill="${p.glow}"/>
      <rect x="61" y="20" width="4" height="44" rx="2" fill="${p.blade}"/>
      <polygon points="63,10 58,22 68,22" fill="${p.glow}"/>
    </svg>
  `;
}

// ฉีดสไตล์ตัวละครจริง สนามรบ และระบบเกต
(function injectStyles() {
  if (document.getElementById("hunterCustomStyles")) return;
  const style = document.createElement("style");
  style.id = "hunterCustomStyles";
  style.textContent = `
    .team-slot-bar {
      display:grid; grid-template-columns:repeat(4,1fr); gap:8px; margin:12px 0;
    }
    .team-slot {
      background:rgba(15,23,42,0.85); border:1px dashed #6366f1; border-radius:12px;
      padding:8px; min-height:92px; display:flex; flex-direction:column; align-items:center; justify-content:center;
      text-align:center; font-size:12px; cursor:pointer; transition:.15s;
    }
    .team-slot:hover { border-color:#a5b4fc; }
    .team-slot.filled { border-style:solid; border-color:#9b7bff; background:rgba(30,27,75,0.75); }
    .gate-grid {
      display:grid; grid-template-columns:repeat(auto-fit,minmax(210px,1fr)); gap:10px; margin:12px 0;
    }
    .gate-card {
      background:rgba(15,23,42,0.85); border:1px solid #334155; border-radius:12px;
      padding:12px; cursor:pointer; transition:.18s;
    }
    .gate-card:hover { border-color:#9b7bff; transform:translateY(-2px); }
    .gate-card.active { border-color:#67e8f9; box-shadow:0 0 18px rgba(103,232,249,0.25); background:rgba(20,35,62,0.9); }

    #battleArenaModal {
      position:fixed; inset:0; background:rgba(5,8,18,0.92); z-index:9999;
      display:flex; align-items:center; justify-content:center; padding:14px; color:#fff;
    }
    .arena-stage {
      width:100%; max-width:840px;
      background:radial-gradient(circle at 50% 35%, #241944 0%, #101629 65%, #070a14 100%);
      border:1px solid #4c3b85; border-radius:16px; padding:18px; box-shadow:0 16px 45px rgba(0,0,0,0.8);
    }
    .battlefield {
      display:grid; grid-template-columns:1fr 1fr; gap:18px; align-items:center;
      padding:14px; margin:10px 0; border-radius:12px;
      background:linear-gradient(180deg, rgba(139,92,246,0.08), rgba(15,23,42,0.55));
      border:1px solid rgba(148,163,184,0.2);
    }
    .side-col { display:grid; grid-template-columns:repeat(2,1fr); gap:10px; }
    .fighter-actor {
      position:relative; display:flex; flex-direction:column; align-items:center;
      padding:8px 6px; border-radius:10px; background:rgba(15,23,42,0.65);
      border:1px solid rgba(129,140,248,0.3); transition:opacity .3s, filter .3s;
    }
    .fighter-actor.enemy { border-color:rgba(248,113,113,0.4); background:rgba(40,15,25,0.65); }
    .hp-track { width:92%; height:8px; background:#090d16; border-radius:5px; overflow:hidden; margin-top:4px; }
    .hp-bar { height:100%; background:#2ed573; transition:width .35s ease; }
    .hp-label { font-size:11px; color:#e2e8f0; margin-top:2px; }

    @keyframes idleBob { 0%,100%{transform:translateY(0)} 50%{transform:translateY(-4px)} }
    @keyframes lungeRight { 0%{transform:translateX(0)} 45%{transform:translateX(28px) scale(1.1)} 100%{transform:translateX(0)} }
    @keyframes lungeLeft { 0%{transform:translateX(0)} 45%{transform:translateX(-28px) scale(1.1)} 100%{transform:translateX(0)} }
    @keyframes hitRecoil { 0%,100%{transform:translateX(0)} 25%{transform:translateX(-10px);filter:brightness(2)} 75%{transform:translateX(10px)} }
    @keyframes healAura { 0%{box-shadow:0 0 0 rgba(46,213,115,0)} 50%{box-shadow:0 0 22px rgba(46,213,115,0.9)} 100%{box-shadow:0 0 0 rgba(46,213,115,0)} }
    @keyframes floatUp { 0%{opacity:1;transform:translate(-50%,0)} 100%{opacity:0;transform:translate(-50%,-44px)} }

    .char-sprite { animation: idleBob 1.8s ease-in-out infinite; }
    .anim-atk-ally { animation: lungeRight .42s ease; z-index:10; }
    .anim-atk-enemy { animation: lungeLeft .42s ease; z-index:10; }
    .anim-hit { animation: hitRecoil .36s ease; }
    .anim-heal { animation: healAura .55s ease; }
    .dmg-popup {
      position:absolute; top:8%; left:50%; font-weight:900; font-size:15px;
      pointer-events:none; text-shadow:0 2px 5px #000; animation:floatUp .85s forwards; z-index:25; white-space:nowrap;
    }
    #arenaLog {
      height:125px; overflow-y:auto; background:#090d16; border:1px solid #27324d;
      border-radius:8px; padding:9px; font-size:12px; line-height:1.5;
    }
    @media(max-width:680px){
      .team-slot-bar{grid-template-columns:repeat(2,1fr);}
      .battlefield{grid-template-columns:1fr;}
    }
  `;
  document.head.appendChild(style);
})();

async function api(url, options = {}) {
  const r = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || "เกิดข้อผิดพลาด");
  return d;
}

function toast(t) {
  const el = $("toast");
  if (!el) return;
  el.textContent = t;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2400);
}

function normalizeSave(raw) {
  if (!raw || typeof raw !== "object") return null;
  const hunters = Array.isArray(raw.hunters) ? raw.hunters : [];
  const validIds = new Set(hunters.map(h => h.id));
  let team = Array.isArray(raw.team)
    ? raw.team.filter(id => validIds.has(id)).slice(0, 4)
    : [];
  if (!team.length && hunters.length) {
    team = hunters.slice(0, 4).map(h => h.id);
  }
  return {
    ...raw,
    hunters,
    team,
    gateIndex: Number(raw.gateIndex) || 0,
    level: Number(raw.level) || 1,
    exp: Number(raw.exp) || 0,
    gold: Number(raw.gold) || 0,
    gems: Number(raw.gems) || 0,
    rank: raw.rank || "E"
  };
}

function setAuthMode(m) {
  authMode = m;
  document.querySelectorAll(".tab").forEach(b => b.classList.toggle("active", b.dataset.auth === m));
  if ($("authSubmit")) $("authSubmit").textContent = m === "login" ? "เข้าสู่ระบบ" : "สมัครสมาชิก";
  if ($("password")) $("password").autocomplete = m === "login" ? "current-password" : "new-password";
  if ($("authError")) $("authError").textContent = "";
}

document.querySelectorAll(".tab").forEach(b => {
  b.onclick = () => setAuthMode(b.dataset.auth);
});

if ($("authForm")) {
  $("authForm").onsubmit = async e => {
    e.preventDefault();
    if ($("authError")) $("authError").textContent = "";
    try {
      await api("/api/" + authMode, {
        method: "POST",
        body: JSON.stringify({
          username: $("username")?.value || "",
          password: $("password")?.value || ""
        })
      });
      await enterGame();
    } catch (err) {
      if ($("authError")) $("authError").textContent = err.message;
    }
  };
}

async function enterGame() {
  const me = await api("/api/me");
  if (!me.user) {
    if ($("auth")) $("auth").hidden = false;
    if ($("game")) $("game").hidden = true;
    return;
  }
  const data = await api("/api/save");
  save = normalizeSave(data.save);
  gates = Array.isArray(data.gates) && data.gates.length ? data.gates : DEFAULT_GATES;

  if ($("auth")) $("auth").hidden = true;
  if ($("game")) $("game").hidden = false;
  if ($("userBadge")) $("userBadge").textContent = me.user.username;
  if ($("welcome")) $("welcome").textContent = "ยินดีต้อนรับ " + me.user.username;

  ensureCustomPanels();
  render();
  connectSocket();
}

function getCurrentGate() {
  const list = gates.length ? gates : DEFAULT_GATES;
  const idx = Math.max(0, Math.min(list.length - 1, Number(save?.gateIndex) || 0));
  return list[idx];
}

// สร้างส่วนจัดทีมเองและเลือกเกตบนหน้าที่มีอยู่โดยไม่ต้องแก้ HTML
function ensureCustomPanels() {
  const hunterList = $("hunterList");
  if (hunterList && !$("teamBuilderBox")) {
    const box = document.createElement("div");
    box.id = "teamBuilderBox";
    box.className = "card";
    box.style.cssText = "padding:14px;margin-bottom:12px;";
    box.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <div><b>จัดทีมฮันเตอร์ (สูงสุด 4 ตัว)</b> <small class="muted">คลิกตัวละครด้านล่างเพื่อเข้า/ถอดจากทีม</small></div>
        <button id="saveTeamBtn" class="primary" type="button">บันทึกทีม</button>
      </div>
      <div id="teamSlotsRow" class="team-slot-bar"></div>
    `;
    hunterList.parentNode.insertBefore(box, hunterList);

    $("saveTeamBtn").onclick = async () => {
      try {
        const d = await api("/api/team", {
          method: "POST",
          body: JSON.stringify({ teamIds: save?.team || [] })
        });
        save = normalizeSave(d.save) || save;
        render();
        toast("บันทึกการจัดทีมเรียบร้อยแล้ว");
      } catch (e) {
        toast(e.message);
      }
    };
  }

  const clearBtn = $("clearDungeon");
  if (clearBtn && !$("gateSelectorBox")) {
    const gBox = document.createElement("div");
    gBox.id = "gateSelectorBox";
    gBox.className = "card";
    gBox.style.cssText = "padding:14px;margin-bottom:12px;";
    gBox.innerHTML = `
      <b>เลือกเกต (Gates) ที่ต้องการบุก</b>
      <div id="gateCardsGrid" class="gate-grid"></div>
    `;
    clearBtn.parentNode.insertBefore(gBox, clearBtn);
  }
}

function toggleHunterInTeam(hunterId) {
  if (!save || !hunterId) return;
  save.team = Array.isArray(save.team) ? [...save.team] : [];
  const idx = save.team.indexOf(hunterId);
  if (idx >= 0) {
    if (save.team.length <= 1) return toast("ต้องมีฮันเตอร์ในทีมอย่างน้อย 1 ตัว");
    save.team.splice(idx, 1);
  } else {
    if (save.team.length >= 4) return toast("ทีมเต็ม 4 ตัวแล้ว (คลิกตัวในทีมเพื่อถอดออก)");
    save.team.push(hunterId);
  }
  renderTeamSlots();
  renderHunterCards();
}

function renderTeamSlots() {
  const row = $("teamSlotsRow");
  if (!row || !save) return;
  const hunters = save.hunters || [];
  const activeTeam = (save.team || []).map(id => hunters.find(h => h.id === id)).filter(Boolean);
  let html = "";
  for (let i = 0; i < 4; i++) {
    const h = activeTeam[i];
    if (h) {
      html += `
        <div class="team-slot filled" data-hunter-id="${esc(h.id)}">
          ${renderCharacterSprite(h.theme, false)}
          <b>${esc(h.name)}</b>
          <small class="muted">[${esc(h.rarity || "")}] ${esc(h.role || "")}</small>
        </div>
      `;
    } else {
      html += `<div class="team-slot"><span class="muted">ช่องที่ ${i + 1}<br>(ว่าง)</span></div>`;
    }
  }
  row.innerHTML = html;
  row.querySelectorAll(".team-slot.filled").forEach(el => {
    el.onclick = () => toggleHunterInTeam(el.dataset.hunterId);
  });
}

function renderHunterCards() {
  const list = $("hunterList");
  if (!list || !save) return;
  const hunters = save.hunters || [];
  const teamSet = new Set(save.team || []);
  list.innerHTML = hunters.map(h => {
    const inTeam = teamSet.has(h.id);
    const skillText = Array.isArray(h.skills) && h.skills.length
      ? h.skills.map(s => s.name).join(" / ")
      : "โจมตีพื้นฐาน";
    const passiveText = h.passive ? `★ ${h.passive.name}: ${h.passive.desc}` : "";
    return `
      <div class="hunter card" data-hunter-id="${esc(h.id)}" style="flex-direction:column;align-items:stretch;gap:8px;cursor:pointer;${inTeam ? "border-color:#67e8f9;" : ""}">
        <div style="display:flex;align-items:center;gap:10px;">
          <div style="width:62px;display:grid;place-items:center;">${renderCharacterSprite(h.theme, false)}</div>
          <div style="flex:1;">
            <b>${esc(h.name)} ${inTeam ? '<span style="color:#67e8f9;font-size:11px;">[ในทีม]</span>' : ""}</b>
            <small style="display:block;">${esc(h.role || "ฮันเตอร์")} · Lv.${esc(h.level || 1)} · พลัง ${esc(h.power || 100)}</small>
          </div>
          <span class="rarity">${esc(h.rarity || "E")}</span>
        </div>
        <div style="font-size:12px;color:#94a3b8;border-top:1px solid rgba(255,255,255,0.08);padding-top:4px;">
          <div><b>สกิล:</b> ${esc(skillText)}</div>
          ${passiveText ? `<div style="color:#fbbf24;">${esc(passiveText)}</div>` : ""}
        </div>
      </div>
    `;
  }).join("");

  list.querySelectorAll(".hunter.card").forEach(el => {
    el.onclick = () => toggleHunterInTeam(el.dataset.hunterId);
  });
}

function renderGateCards() {
  const grid = $("gateCardsGrid");
  if (!grid || !save) return;
  const list = gates.length ? gates : DEFAULT_GATES;
  grid.innerHTML = list.map((g, i) => {
    const active = i === Number(save.gateIndex || 0);
    return `
      <div class="gate-card ${active ? "active" : ""}" data-gate-idx="${i}">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <b>${esc(g.title)}</b>
          <span class="rarity">${esc(g.danger)}</span>
        </div>
        <div class="muted" style="margin:4px 0;">${esc(g.subtitle)}</div>
        <div style="font-size:11px;color:#67e8f9;">รางวัล: +${g.goldBase}G · +${g.expBase} EXP · +${g.gemBase} Gems</div>
      </div>
    `;
  }).join("");

  grid.querySelectorAll(".gate-card").forEach(el => {
    el.onclick = async () => {
      try {
        const d = await api("/api/gate/select", {
          method: "POST",
          body: JSON.stringify({ gateIndex: Number(el.dataset.gateIdx) })
        });
        save = normalizeSave(d.save) || save;
        render();
        toast(`เลือก ${d.gate?.title || getCurrentGate().title} แล้ว`);
      } catch (e) {
        toast(e.message);
      }
    };
  });
}

function render() {
  if (!save) return;
  const hunters = save.hunters || [];
  const gate = getCurrentGate();
  const teamLen = (save.team || []).length || Math.min(hunters.length, 4);
  const level = save.level || 1;
  const exp = save.exp || 0;
  const gold = save.gold || 0;
  const gems = save.gems || 0;

  if ($("mainHunterName")) $("mainHunterName").textContent = hunters[0]?.name || "นักล่าใหม่";
  if ($("mainPower")) $("mainPower").textContent = hunters[0]?.power || 0;
  if ($("teamCount")) $("teamCount").textContent = teamLen + " / 4";
  if ($("homeFloor")) $("homeFloor").textContent = gate.rank + "-Rank Gate";
  if ($("missionDungeonCount")) $("missionDungeonCount").textContent = ((save.gateIndex || 0) > 0 ? "1" : "0") + "/1";
  if ($("missionDungeonProgress")) $("missionDungeonProgress").style.width = ((save.gateIndex || 0) > 0 ? "100%" : "0%");
  if ($("missionSummonCount")) $("missionSummonCount").textContent = (hunters.length > 1 ? "1" : "0") + "/1";
  if ($("missionSummonProgress")) $("missionSummonProgress").style.width = (hunters.length > 1 ? "100%" : "0%");
  if ($("level")) $("level").textContent = level;
  if ($("exp")) $("exp").textContent = exp + " / " + (level * 100) + " EXP";
  if ($("gold")) $("gold").textContent = gold.toLocaleString();
  if ($("gems")) $("gems").textContent = gems;
  if ($("hunterCount")) $("hunterCount").textContent = hunters.length;
  if ($("rank")) $("rank").textContent = save.rank || "E";
  if ($("floor")) $("floor").textContent = gate.rank + "-Rank";

  renderTeamSlots();
  renderHunterCards();
  renderGateCards();
}

function showPage(p) {
  document.querySelectorAll(".page").forEach(x => { x.hidden = x.id !== "page-" + p; });
  document.querySelectorAll(".navbtn").forEach(x => x.classList.toggle("active", x.dataset.page === p));
}

document.querySelectorAll(".navbtn").forEach(b => {
  b.onclick = () => showPage(b.dataset.page);
});

document.querySelectorAll("[data-goto]").forEach(b => {
  b.onclick = () => showPage(b.dataset.goto);
});

if ($("summonBtn")) {
  $("summonBtn").onclick = async () => {
    const btn = $("summonBtn");
    btn.disabled = true;
    try {
      const d = await api("/api/summon", { method: "POST", body: "{}" });
      if (d.save) save = normalizeSave(d.save) || save;
      render();
      const sk = Array.isArray(d.hero?.skills) ? d.hero.skills.map(x => x.name).join(", ") : "";
      if ($("summonResult")) {
        $("summonResult").textContent = `✦ [${d.hero.rarity}] ${d.hero.name} (${d.hero.role}) | สกิล: ${sk}`;
      }
      toast("อัญเชิญสำเร็จ");
    } catch (e) {
      toast(e.message);
    } finally {
      btn.disabled = false;
    }
  };
}

function playGateAnimation(data, onFinish) {
  const old = document.getElementById("battleArenaModal");
  if (old) old.remove();

  const battle = data?.battle || {};
  const gate = battle.gate || getCurrentGate();
  const initialAllies = Array.isArray(battle.initialAllies) ? battle.initialAllies : [];
  const initialEnemies = Array.isArray(battle.initialEnemies) ? battle.initialEnemies : [];
  const events = Array.isArray(battle.events) ? battle.events : [];

  const modal = document.createElement("div");
  modal.id = "battleArenaModal";

  const renderFighter = (u, isEnemy) => {
    const uid = domId(u.instanceId);
    return `
      <div class="fighter-actor ${isEnemy ? "enemy" : ""}" id="unit_${uid}">
        ${renderCharacterSprite(u.theme, isEnemy)}
        <div style="font-weight:bold;font-size:12px;">${esc(u.name)}</div>
        <div class="hp-track"><div class="hp-bar" id="hpfill_${uid}" style="width:100%;"></div></div>
        <div class="hp-label" id="hptext_${uid}">${esc(u.maxHp)}/${esc(u.maxHp)}${(u.shield || 0) > 0 ? ` (+โล่ ${esc(u.shield)})` : ""}</div>
      </div>
    `;
  };

  modal.innerHTML = `
    <div class="arena-stage">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <h3 style="margin:0;">🌀 บุก ${esc(gate.title)} (${esc(gate.danger)})</h3>
        <button id="skipBattleBtn" type="button" style="padding:5px 12px;border-radius:6px;border:none;background:#475569;color:#fff;cursor:pointer;">ข้าม</button>
      </div>
      <div class="battlefield">
        <div>
          <div style="font-size:12px;color:#38bdf8;margin-bottom:6px;">ทีมฮันเตอร์</div>
          <div class="side-col">${initialAllies.map(a => renderFighter(a, false)).join("")}</div>
        </div>
        <div>
          <div style="font-size:12px;color:#f87171;margin-bottom:6px;">อสูรในเกต</div>
          <div class="side-col">${initialEnemies.map(e => renderFighter(e, true)).join("")}</div>
        </div>
      </div>
      <div id="arenaLog"></div>
      <div id="arenaResultBar" style="margin-top:12px;text-align:center;display:none;">
        <div id="arenaResultText" style="font-weight:bold;font-size:15px;margin-bottom:8px;"></div>
        <button id="closeArenaBtn" class="primary" type="button">ยืนยันผล</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  const logBox = document.getElementById("arenaLog");
  let stopped = false;
  let timerId = null;
  let idx = 0;

  const spawnPopup = (rawId, text, color) => {
    const card = document.getElementById("unit_" + domId(rawId));
    if (!card) return;
    const p = document.createElement("div");
    p.className = "dmg-popup";
    p.style.color = color;
    p.textContent = text;
    card.appendChild(p);
    setTimeout(() => p.remove(), 850);
  };

  const applyEvent = ev => {
    if (!ev) return;
    try {
      const atkCard = document.getElementById("unit_" + domId(ev.attackerId));
      const tgtId = domId(ev.targetId);
      const tgtCard = document.getElementById("unit_" + tgtId);

      if (atkCard) {
        const atkClass = String(ev.attackerId || "").startsWith("enemy_") ? "anim-atk-enemy" : "anim-atk-ally";
        atkCard.classList.remove("anim-atk-ally", "anim-atk-enemy");
        void atkCard.offsetWidth;
        atkCard.classList.add(atkClass);
      }

      if (tgtCard) {
        if (ev.type === "damage") {
          tgtCard.classList.remove("anim-hit");
          void tgtCard.offsetWidth;
          tgtCard.classList.add("anim-hit");
          spawnPopup(ev.targetId, ev.isCrit ? `-${ev.amount} CRIT!` : `-${ev.amount}`, ev.isCrit ? "#fbbf24" : "#ff4757");
        } else if (ev.type === "heal") {
          tgtCard.classList.remove("anim-heal");
          void tgtCard.offsetWidth;
          tgtCard.classList.add("anim-heal");
          spawnPopup(ev.targetId, `+${ev.amount} HP`, "#2ed573");
        } else if (ev.type === "shield") {
          spawnPopup(ev.targetId, `+โล่ ${ev.amount}`, "#38bdf8");
        }

        const maxHp = Math.max(1, Number(ev.targetMaxHp) || 1);
        const curHp = Math.max(0, Number(ev.targetHp) || 0);
        const pct = Math.max(0, Math.min(100, (curHp / maxHp) * 100));
        const fill = document.getElementById("hpfill_" + tgtId);
        const txt = document.getElementById("hptext_" + tgtId);
        if (fill) {
          fill.style.width = pct + "%";
          fill.style.background = pct <= 25 ? "#ff4757" : pct <= 50 ? "#ffa502" : "#2ed573";
        }
        if (txt) {
          txt.textContent = `${curHp}/${maxHp}${(ev.targetShield || 0) > 0 ? ` (+โล่ ${ev.targetShield})` : ""}`;
        }
        if (curHp <= 0) {
          tgtCard.style.opacity = "0.35";
          tgtCard.style.filter = "grayscale(100%)";
        }
      }

      if (ev.log && logBox) {
        const line = document.createElement("div");
        line.textContent = "• " + ev.log;
        line.style.color = ev.type === "heal" ? "#4ade80" : ev.type === "shield" ? "#38bdf8" : "#f8fafc";
        logBox.appendChild(line);
        logBox.scrollTop = logBox.scrollHeight;
      }
    } catch (_) {}
  };

  const finishBattle = () => {
    stopped = true;
    clearTimeout(timerId);
    const skipBtn = document.getElementById("skipBattleBtn");
    if (skipBtn) skipBtn.disabled = true;

    const bar = document.getElementById("arenaResultBar");
    const txt = document.getElementById("arenaResultText");
    if (bar && txt) {
      bar.style.display = "block";
      if (data.win) {
        const rw = data.reward || {};
        txt.style.color = "#4ade80";
        txt.textContent = `🎉 เคลียร์เกตสำเร็จ! +${rw.gold || 0} Gold · +${rw.exp || 0} EXP · +${rw.gems || 0} Gems`;
      } else {
        txt.style.color = "#f87171";
        txt.textContent = "💀 บุกเกตไม่สำเร็จ! จัดทีมใหม่หรืออัญเชิญฮันเตอร์เพิ่ม";
      }
    }

    const closeBtn = document.getElementById("closeArenaBtn");
    if (closeBtn) {
      closeBtn.onclick = () => {
        modal.remove();
        onFinish();
      };
    }
  };

  const skipBtn = document.getElementById("skipBattleBtn");
  if (skipBtn) {
    skipBtn.onclick = () => {
      if (stopped) return;
      clearTimeout(timerId);
      while (idx < events.length) {
        applyEvent(events[idx++]);
      }
      finishBattle();
    };
  }

  const step = () => {
    if (stopped) return;
    if (idx >= events.length) {
      finishBattle();
      return;
    }
    applyEvent(events[idx++]);
    timerId = setTimeout(step, 520);
  };

  step();
}

if ($("clearDungeon")) {
  $("clearDungeon").onclick = async () => {
    if (isBattling) return;
    const btn = $("clearDungeon");
    isBattling = true;
    btn.disabled = true;
    try {
      const d = await api("/api/dungeon/clear", { method: "POST", body: "{}" });
      playGateAnimation(d, () => {
        if (d.save) save = normalizeSave(d.save) || save;
        render();
        isBattling = false;
        btn.disabled = false;
        if (d.win) {
          const rw = d.reward || {};
          toast(`เคลียร์เกตสำเร็จ! +${rw.gold || 0} Gold · +${rw.exp || 0} EXP · +${rw.gems || 0} Gems`);
        } else {
          toast("บุกเกตไม่สำเร็จ!");
        }
      });
    } catch (e) {
      isBattling = false;
      btn.disabled = false;
      toast(e.message);
    }
  };
}

if ($("logout")) {
  $("logout").onclick = async () => {
    if (socket) {
      socket.disconnect();
      socket = null;
    }
    await api("/api/logout", { method: "POST" }).catch(() => {});
    save = null;
    if ($("auth")) $("auth").hidden = false;
    if ($("game")) $("game").hidden = true;
    if ($("userBadge")) $("userBadge").textContent = "GUEST";
  };
}

function connectSocket() {
  if (typeof io !== "function") return;
  if (socket) socket.disconnect();
  socket = io();
  socket.on("online", users => {
    if ($("onlineList")) {
      $("onlineList").innerHTML = (Array.isArray(users) && users.length)
        ? users.map(u => `<div class="online-user">${esc(u)}</div>`).join("")
        : "ยังไม่มีนักล่าออนไลน์";
    }
  });
  socket.on("chat", m => addChat(m.username, m.text));
  socket.on("system", m => addChat("SYSTEM", m.text));
}

function addChat(name, msg) {
  const log = $("chatLog");
  if (!log) return;
  const el = document.createElement("div");
  el.className = "chat-line";
  const b = document.createElement("b");
  b.textContent = name + ": ";
  el.append(b, document.createTextNode(msg));
  log.append(el);
  log.scrollTop = log.scrollHeight;
}

if ($("chatForm")) {
  $("chatForm").onsubmit = e => {
    e.preventDefault();
    const input = $("chatInput");
    const v = input?.value.trim();
    if (v && socket) {
      socket.emit("chat", v);
      input.value = "";
    }
  };
}

api("/api/me").then(d => {
  if (d.user) enterGame();
}).catch(() => {});
