let authMode = "login";
let save = null;
let socket = null;
let gates = [];

const $ = (id) => document.getElementById(id);

const DEFAULT_GATES = [
  { rank: "E", title: "E-Rank Gate", subtitle: "เกตระดับต่ำ · ตายแล้วตายเลย!", danger: "ปกติ (Permadeath)", mult: 1.00, goldBase: 120, expBase: 30, gemBase: 3 },
  { rank: "D", title: "D-Rank Gate", subtitle: "เกตระดับกลางต่ำ · ฮันเตอร์ที่ HP เหลือ 0 สูญหายถาวร", danger: "เฝ้าระวัง (Permadeath)", mult: 1.35, goldBase: 190, expBase: 45, gemBase: 4 },
  { rank: "C", title: "C-Rank Gate", subtitle: "เกตระดับกลาง · รังอสูรเงาสุดอันตราย", danger: "อันตราย (Permadeath)", mult: 1.80, goldBase: 280, expBase: 65, gemBase: 5 },
  { rank: "B", title: "B-Rank Gate", subtitle: "เกตระดับสูง · ป้อมอัศวินมืด", danger: "รุนแรง (Permadeath)", mult: 2.40, goldBase: 400, expBase: 95, gemBase: 7 },
  { rank: "A", title: "A-Rank Gate", subtitle: "เกตระดับวิกฤต · หุบเหวมังกรเพลิง", danger: "วิกฤต (Permadeath)", mult: 3.20, goldBase: 580, expBase: 140, gemBase: 9 },
  { rank: "S", title: "S-Rank / Red Gate", subtitle: "เกตระดับหายนะ · เกาะเจจู & ราชันอสูร", danger: "RED GATE (Permadeath)", mult: 4.30, goldBase: 900, expBase: 220, gemBase: 14 }
];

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

(function injectStyles() {
  const style = document.createElement("style");
  style.textContent = `
    .team-slot-bar { display:grid; grid-template-columns:repeat(4,1fr); gap:8px; margin-top:8px; }
    .team-slot {
      background:rgba(15,23,42,0.85); border:1px dashed #6366f1; border-radius:12px;
      padding:8px; min-height:102px; display:flex; flex-direction:column; align-items:center; justify-content:center;
      text-align:center; font-size:12px; cursor:pointer;
    }
    .team-slot.filled { border-style:solid; border-color:#9b7bff; background:rgba(30,27,75,0.75); }
    .gate-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(210px,1fr)); gap:10px; margin-top:8px; }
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

function esc(s) {
  return String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

async function api(url, options = {}) {
  const r = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options
  });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || "เกิดข้อผิดพลาด");
  return d;
}

function toast(t) {
  $("toast").textContent = t;
  $("toast").classList.add("show");
  setTimeout(() => $("toast").classList.remove("show"), 2600);
}

function setAuthMode(m) {
  authMode = m;
  document.querySelectorAll(".tab").forEach((b) =>
    b.classList.toggle("active", b.dataset.auth === m)
  );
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
    await api("/api/" + authMode, {
      method: "POST",
      body: JSON.stringify({
        username: $("username").value,
        password: $("password").value
      })
    });
    await enterGame();
  } catch (err) {
    $("authError").textContent = err.message;
  }
};

async function enterGame() {
  const me = await api("/api/me");
  if (!me.user) {
    $("auth").hidden = false;
    $("game").hidden = true;
    return;
  }
  const data = await api("/api/save");
  save = data.save;
  gates = data.gates || DEFAULT_GATES;
  $("auth").hidden = true;
  $("game").hidden = false;
  $("userBadge").textContent = me.user.username;
  $("welcome").textContent = "ยินดีต้อนรับ " + me.user.username;
  render();
  connectSocket();
}

function getCurrentGate() {
  const list = gates.length ? gates : DEFAULT_GATES;
  const idx = Math.max(0, Math.min(list.length - 1, Number(save?.gateIndex) || 0));
  return list[idx];
}

function toggleHunterInTeam(hunterId) {
  if (!save) return;
  save.team = save.team || [];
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
  const activeTeam = (save.team || [])
    .map((id) => save.hunters.find((h) => h.id === id))
    .filter(Boolean);
  let html = "";
  for (let i = 0; i < 4; i++) {
    const h = activeTeam[i];
    if (h) {
      html += `
        <div class="team-slot filled" onclick="toggleHunterInTeam('${esc(h.id)}')">
          ${renderCharacterSprite(h.theme, false)}
          <b>${esc(h.name)}</b>
          <small class="muted">[${esc(h.rarity)}] ${esc(h.role)}</small>
        </div>
      `;
    } else {
      html += `<div class="team-slot"><span class="muted">ช่องที่ ${i + 1}<br>(ว่าง)</span></div>`;
    }
  }
  row.innerHTML = html;
}

function renderHunterCards() {
  const list = $("hunterList");
  if (!list || !save) return;
  if (save.hunters.length === 0) {
    list.innerHTML = `<div class="card" style="padding:14px;color:#f87171;">ฮันเตอร์ของคุณตายหมดแล้ว! ไปที่หน้า "อัญเชิญ" เพื่อรับฮันเตอร์ใหม่</div>`;
    return;
  }
  const teamSet = new Set(save.team || []);
  list.innerHTML = save.hunters
    .map((h) => {
      const inTeam = teamSet.has(h.id);
      const skillText = h.skills ? h.skills.map((s) => s.name).join(" / ") : "โจมตีพื้นฐาน";
      const passiveText = h.passive ? `★ ${h.passive.name}: ${h.passive.desc}` : "";
      return `
        <div class="hunter card" style="flex-direction:column;align-items:stretch;gap:8px;cursor:pointer;${
          inTeam ? "border-color:#67e8f9;" : ""
        }" onclick="toggleHunterInTeam('${esc(h.id)}')">
          <div style="display:flex;align-items:center;gap:10px;">
            <div style="width:62px;display:grid;place-items:center;">${renderCharacterSprite(
              h.theme,
              false
            )}</div>
            <div style="flex:1;">
              <b>${esc(h.name)} ${
        inTeam ? '<span style="color:#67e8f9;font-size:11px;">[ในทีม]</span>' : ""
      }</b>
              <small style="display:block;">${esc(h.role)} · Lv.${h.level || 1} · พลัง ${
        h.power || 100
      }</small>
            </div>
            <span class="rarity">${esc(h.rarity)}</span>
          </div>
          <div style="font-size:12px;color:#94a3b8;border-top:1px solid rgba(255,255,255,0.08);padding-top:4px;">
            <div><b>สกิล:</b> ${esc(skillText)}</div>
            ${passiveText ? `<div style="color:#fbbf24;">${esc(passiveText)}</div>` : ""}
          </div>
        </div>
      `;
    })
    .join("");
}

function renderGateCards() {
  const grid = $("gateCardsGrid");
  if (!grid || !save) return;
  const list = gates.length ? gates : DEFAULT_GATES;
  grid.innerHTML = list
    .map((g, i) => {
      const active = i === Number(save.gateIndex || 0);
      return `
        <div class="gate-card ${active ? "active" : ""}" data-gate-idx="${i}">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <b>${esc(g.title)}</b>
            <span class="rarity">${esc(g.danger)}</span>
          </div>
          <div class="muted" style="margin:4px 0;">${esc(g.subtitle)}</div>
          <div style="font-size:11px;color:#67e8f9;">รางวัล: +${g.goldBase}G · +${
        g.expBase
      } EXP · +${g.gemBase} Gems</div>
        </div>
      `;
    })
    .join("");
  grid.querySelectorAll(".gate-card").forEach((el) => {
    el.onclick = async () => {
      try {
        const d = await api("/api/gate/select", {
          method: "POST",
          body: JSON.stringify({ gateIndex: Number(el.dataset.gateIdx) })
        });
        save = d.save;
        render();
        toast(`เลือก ${d.gate.title} แล้ว`);
      } catch (e) {
        toast(e.message);
      }
    };
  });
}

function render() {
  const gate = getCurrentGate();
  const teamLen = (save.team || []).length || Math.min(save.hunters.length, 4);
  $("mainHunterName").textContent = save.hunters[0]?.name || "ไม่มีฮันเตอร์";
  $("mainPower").textContent = save.hunters[0]?.power || 0;
  $("teamCount").textContent = teamLen + " / 4";
  $("homeFloor").textContent = gate.rank + "-Rank Gate";
  $("deadCount").textContent = save.deadCount || 0;
  $("missionDungeonCount").textContent = ((save.gateIndex || 0) > 0 ? "1" : "0") + "/1";
  $("missionDungeonProgress").style.width = (save.gateIndex || 0) > 0 ? "100%" : "0%";
  $("missionSummonCount").textContent = (save.hunters.length > 1 ? "1" : "0") + "/1";
  $("missionSummonProgress").style.width = save.hunters.length > 1 ? "100%" : "0%";
  $("level").textContent = save.level;
  $("exp").textContent = save.exp + " / " + save.level * 100 + " EXP";
  $("gold").textContent = save.gold.toLocaleString();
  $("gems").textContent = save.gems;
  $("hunterCount").textContent = save.hunters.length;
  $("rank").textContent = save.rank;
  $("floor").textContent = gate.rank + "-Rank Gate";

  renderTeamSlots();
  renderHunterCards();
  renderGateCards();
}

function showPage(p) {
  document.querySelectorAll(".page").forEach((x) => {
    x.hidden = x.id !== "page-" + p;
  });
  document.querySelectorAll(".navbtn").forEach((x) =>
    x.classList.toggle("active", x.dataset.page === p)
  );
}

document.querySelectorAll(".navbtn").forEach((b) => {
  b.onclick = () => showPage(b.dataset.page);
});

document.querySelectorAll("[data-goto]").forEach((b) => {
  b.onclick = () => showPage(b.dataset.goto);
});

$("saveTeamBtn").onclick = async () => {
  try {
    const d = await api("/api/team", {
      method: "POST",
      body: JSON.stringify({ teamIds: save.team })
    });
    save = d.save;
    render();
    toast("บันทึกการจัดทีมเรียบร้อยแล้ว");
  } catch (e) {
    toast(e.message);
  }
};

$("summonBtn").onclick = async () => {
  try {
    const d = await api("/api/summon", { method: "POST", body: "{}" });
    save = d.save;
    render();
    const sk = d.hero.skills ? d.hero.skills.map((x) => x.name).join(", ") : "";
    $("summonResult").textContent = `✦ [${d.hero.rarity}] ${d.hero.name} (${d.hero.role}) | สกิล: ${sk}`;
    toast("อัญเชิญสำเร็จ");
  } catch (e) {
    toast(e.message);
  }
};

function playGateAnimation(data, onFinish) {
  const old = document.getElementById("battleArenaModal");
  if (old) old.remove();

  const modal = document.createElement("div");
  modal.id = "battleArenaModal";

  const renderFighter = (u, isEnemy) => `
    <div class="fighter-actor ${isEnemy ? "enemy" : ""}" id="unit_${u.instanceId}">
      ${renderCharacterSprite(u.theme, isEnemy)}
      <div style="font-weight:bold;font-size:12px;">${esc(u.name)}</div>
      <div class="hp-track"><div class="hp-bar" id="hpfill_${u.instanceId}" style="width:100%;"></div></div>
      <div class="hp-label" id="hptext_${u.instanceId}">${u.maxHp}/${u.maxHp}${
    u.shield > 0 ? ` (+โล่ ${u.shield})` : ""
  }</div>
    </div>
  `;

  modal.innerHTML = `
    <div class="arena-stage">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <h3 style="margin:0;">🌀 บุก ${esc(data.battle.gate.title)} · ${esc(
    data.battle.gate.danger
  )}</h3>
        <button id="skipBattleBtn" style="padding:5px 12px;border-radius:6px;border:none;background:#475569;color:#fff;cursor:pointer;">ข้าม</button>
      </div>
      <div class="battlefield">
        <div>
          <div style="font-size:12px;color:#38bdf8;margin-bottom:6px;">ทีมฮันเตอร์ (ตายถาวร!)</div>
          <div class="side-col">${data.battle.initialAllies
            .map((a) => renderFighter(a, false))
            .join("")}</div>
        </div>
        <div>
          <div style="font-size:12px;color:#f87171;margin-bottom:6px;">อสูรในเกต</div>
          <div class="side-col">${data.battle.initialEnemies
            .map((e) => renderFighter(e, true))
            .join("")}</div>
        </div>
      </div>
      <div id="arenaLog"></div>
      <div id="arenaResultBar" style="margin-top:12px;text-align:center;display:none;">
        <div id="arenaResultText" style="font-weight:bold;font-size:14px;margin-bottom:8px;"></div>
        <button id="closeArenaBtn" class="primary" type="button">ยืนยันผล</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  const logBox = document.getElementById("arenaLog");
  let stopped = false;

  const spawnPopup = (unitId, text, color) => {
    const card = document.getElementById("unit_" + unitId);
    if (!card) return;
    const p = document.createElement("div");
    p.className = "dmg-popup";
    p.style.color = color;
    p.textContent = text;
    card.appendChild(p);
    setTimeout(() => p.remove(), 850);
  };

  const applyEvent = (ev) => {
    const atkCard = document.getElementById("unit_" + ev.attackerId);
    const tgtCard = document.getElementById("unit_" + ev.targetId);

    if (atkCard) {
      const atkClass = ev.attackerId.startsWith("enemy_")
        ? "anim-atk-enemy"
        : "anim-atk-ally";
      atkCard.classList.remove("anim-atk-ally", "anim-atk-enemy");
      void atkCard.offsetWidth;
      atkCard.classList.add(atkClass);
    }

    if (tgtCard) {
      if (ev.type === "damage") {
        tgtCard.classList.remove("anim-hit");
        void tgtCard.offsetWidth;
        tgtCard.classList.add("anim-hit");
        spawnPopup(
          ev.targetId,
          ev.isCrit ? `-${ev.amount} CRIT!` : `-${ev.amount}`,
          ev.isCrit ? "#fbbf24" : "#ff4757"
        );
      } else if (ev.type === "heal") {
        tgtCard.classList.remove("anim-heal");
        void tgtCard.offsetWidth;
        tgtCard.classList.add("anim-heal");
        spawnPopup(ev.targetId, `+${ev.amount} HP`, "#2ed573");
      } else if (ev.type === "shield") {
        spawnPopup(ev.targetId, `+โล่ ${ev.amount}`, "#38bdf8");
      }

      const pct = Math.max(0, Math.min(100, (ev.targetHp / ev.targetMaxHp) * 100));
      const fill = document.getElementById("hpfill_" + ev.targetId);
      const txt = document.getElementById("hptext_" + ev.targetId);
      if (fill) {
        fill.style.width = pct + "%";
        fill.style.background =
          pct <= 25 ? "#ff4757" : pct <= 50 ? "#ffa502" : "#2ed573";
      }
      if (txt) {
        txt.textContent =
          ev.targetHp <= 0
            ? "DEAD (ตายถาวร)"
            : `${ev.targetHp}/${ev.targetMaxHp}${
                ev.targetShield > 0 ? ` (+โล่ ${ev.targetShield})` : ""
              }`;
      }
      if (ev.targetHp <= 0) {
        tgtCard.style.opacity = "0.35";
        tgtCard.style.filter = "grayscale(100%)";
      }
    }

    const line = document.createElement("div");
    line.textContent = "• " + ev.log;
    line.style.color =
      ev.log.includes("ตายถาวร")
        ? "#f87171"
        : ev.type === "heal"
        ? "#4ade80"
        : ev.type === "shield"
        ? "#38bdf8"
        : "#f8fafc";
    logBox.appendChild(line);
    logBox.scrollTop = logBox.scrollHeight;
  };

  const finishBattle = () => {
    stopped = true;
    const bar = document.getElementById("arenaResultBar");
    const txt = document.getElementById("arenaResultText");
    bar.style.display = "block";
    const deadText =
      data.battle.deadHunterNames && data.battle.deadHunterNames.length
        ? ` · ตายถาวร: ${data.battle.deadHunterNames.join(", ")}`
        : "";
    if (data.win) {
      txt.style.color = "#4ade80";
      txt.textContent = `🎉 เคลียร์เกตสำเร็จ! +${data.reward.gold} Gold · +${data.reward.exp} EXP · +${data.reward.gems} Gems${deadText}`;
    } else {
      txt.style.color = "#f87171";
      txt.textContent = `💀 บุกเกตไม่สำเร็จ!${deadText}`;
    }
    document.getElementById("closeArenaBtn").onclick = () => {
      modal.remove();
      onFinish();
    };
  };

  document.getElementById("skipBattleBtn").onclick = () => {
    if (stopped) return;
    data.battle.events.forEach(applyEvent);
    finishBattle();
  };

  let idx = 0;
  const step = () => {
    if (stopped) return;
    if (idx >= data.battle.events.length) {
      finishBattle();
      return;
    }
    applyEvent(data.battle.events[idx++]);
    setTimeout(step, 520);
  };
  step();
}

$("clearDungeon").onclick = async () => {
  try {
    const d = await api("/api/dungeon/clear", { method: "POST", body: "{}" });
    playGateAnimation(d, () => {
      save = d.save;
      render();
      if (d.win) {
        toast(
          `เคลียร์เกตสำเร็จ! +${d.reward.gold} Gold · +${d.reward.exp} EXP · +${d.reward.gems} Gems`
        );
      } else {
        toast("บุกเกตไม่สำเร็จ!");
      }
    });
  } catch (e) {
    toast(e.message);
  }
};

$("logout").onclick = async () => {
  if (socket) socket.disconnect();
  await api("/api/logout", { method: "POST" });
  $("auth").hidden = false;
  $("game").hidden = true;
  $("userBadge").textContent = "GUEST";
};

function connectSocket() {
  if (socket) socket.disconnect();
  socket = io();
  socket.on("online", (users) => {
    $("onlineList").innerHTML =
      users.map((u) => `<div class="online-user">${esc(u)}</div>`).join("") ||
      "ยังไม่มีนักล่าออนไลน์";
  });
  socket.on("chat", (m) => addChat(m.username, m.text));
  socket.on("system", (m) => addChat("SYSTEM", m.text));
}

function addChat(name, msg) {
  const el = document.createElement("div");
  el.className = "chat-line";
  const b = document.createElement("b");
  b.textContent = name + ": ";
  el.append(b, document.createTextNode(msg));
  $("chatLog").append(el);
  $("chatLog").scrollTop = $("chatLog").scrollHeight;
}

$("chatForm").onsubmit = (e) => {
  e.preventDefault();
  const v = $("chatInput").value.trim();
  if (v && socket) {
    socket.emit("chat", v);
    $("chatInput").value = "";
  }
};

api("/api/me")
  .then((d) => {
    if (d.user) enterGame();
  })
  .catch(() => {});
