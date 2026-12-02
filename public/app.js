let activeCategory = "squad";
let activeGachaTab = "character"; // character | equip
let save = null;
let socket = null;
let gates = [];
let storyChapters = [];
let missions = [];
let shopItems = [];
let loginRewards = [];
let sellGoldMap = { R: 60, SR: 160, SSR: 420, UR: 950, SECRET: 2200 };
let guildInfo = null;
let guildBoard = [];
let selectedHunterId = null;

// autoMode: null | "GATE_REPEAT" | "GATE_NEXT" | "STORY_REPEAT" | "STORY_NEXT"
let autoMode = null;
let autoTimer = null;

const $ = (id) => document.getElementById(id);

function esc(s) {
  return String(s ?? "")
    .replaceAll("&", "&")
    .replaceAll("<", "<")
    .replaceAll(">", ">")
    .replaceAll('"', '"')
    .replaceAll("'", "'");
}

function fmtNum(n) {
  return Number(n || 0).toLocaleString();
}

function toast(t) {
  $("toast").textContent = t;
  $("toast").classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => $("toast").classList.remove("show"), 2600);
}

async function api(url, options = {}) {
  const r = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...options
  });
  const d = await r.json();
  if (r.status === 401) {
    window.location.replace("/login.html");
    throw new Error("เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่");
  }
  if (!r.ok) throw new Error(d.error || "เกิดข้อผิดพลาด");
  return d;
}

function setCategory(cat) {
  activeCategory = cat;
  document.querySelectorAll(".cat-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.cat === cat);
  });
  document.querySelectorAll(".cat-pane").forEach((p) => {
    p.classList.toggle("active", p.dataset.pane === cat);
  });
}

document.querySelectorAll(".cat-btn").forEach((btn) => {
  btn.onclick = () => setCategory(btn.dataset.cat);
});

function setGachaBanner(mode) {
  activeGachaTab = mode;
  $("characterGachaBox").style.display = mode === "character" ? "" : "none";
  $("equipGachaBox").style.display = mode === "equip" ? "" : "none";
}

$("pickCharacterGachaBtn").onclick = () => setGachaBanner("character");
$("pickEquipGachaBtn").onclick = () => setGachaBanner("equip");

function getEffectiveStats(h, inventory = []) {
  const base = h.stats || { hp: 120, atk: 24, def: 12, spd: 12 };
  const lvScale = 1 + ((h.level || 1) - 1) * 0.14;
  let hp = Math.round(base.hp * lvScale);
  let atk = Math.round(base.atk * lvScale);
  let def = Math.round(base.def * lvScale);
  const spd = base.spd || 12;

  const equippedIds = [h.equipped?.weapon, h.equipped?.armor].filter(Boolean);
  for (const eqId of equippedIds) {
    const eq = inventory.find((x) => x.id === eqId);
    if (eq && eq.stats) {
      hp += Number(eq.stats.hp || 0);
      atk += Number(eq.stats.atk || 0);
      def += Number(eq.stats.def || 0);
    }
  }
  return { hp, atk, def, spd };
}

function calcHunterPower(h, inventory = []) {
  const eff = getEffectiveStats(h, inventory);
  return Math.round(eff.hp * 0.4 + eff.atk * 2.5 + eff.def * 1.5 + eff.spd);
}

function calcTeamPower() {
  if (!save) return 0;
  return (save.team || [])
    .map((id) => save.hunters.find((h) => h.id === id))
    .filter(Boolean)
    .reduce((sum, h) => sum + (h.power || calcHunterPower(h, save.inventory)), 0);
}

function renderCharacterSprite(theme, isEnemy = false) {
  const flip = isEnemy ? "transform: scaleX(-1);" : "";
  const palettes = {
    jinwoo:    { body: "#11162a", trim: "#a855f7", glow: "#c084fc", hair: "#090d1a", blade: "#e9d5ff", aura: "#7c3aed" },
    igris:     { body: "#7f1d1d", trim: "#f87171", glow: "#fb7185", hair: "#ef4444", blade: "#fecaca", aura: "#dc2626" },
    cha:       { body: "#f8fafc", trim: "#facc15", glow: "#fde047", hair: "#fef08a", blade: "#38bdf8", aura: "#eab308" },
    beru:      { body: "#1e1b4b", trim: "#818cf8", glow: "#a5b4fc", hair: "#312e81", blade: "#ddd6fe", aura: "#4f46e5" },
    dragon:    { body: "#450a0a", trim: "#fb923c", glow: "#fdba74", hair: "#ea580c", blade: "#fed7aa", aura: "#c2410c" },
    shadow:    { body: "#090d16", trim: "#8b5cf6", glow: "#a78bfa", hair: "#1e1b4b", blade: "#c4b5fd", aura: "#6d28d9" },
    healer:    { body: "#ecfdf5", trim: "#34d399", glow: "#6ee7b7", hair: "#065f46", blade: "#a7f3d0", aura: "#10b981" },
    healer_ur: { body: "#f0fdf4", trim: "#4ade80", glow: "#86efac", hair: "#facc15", blade: "#bbf7d0", aura: "#22c55e" },
    bear:      { body: "#451a03", trim: "#fbbf24", glow: "#fcd34d", hair: "#78350f", blade: "#fef08a", aura: "#d97706" },
    goblin:    { body: "#14532d", trim: "#4ade80", glow: "#86efac", hair: "#166534", blade: "#cbd5e1", aura: "#15803d" },
    brute:     { body: "#334155", trim: "#fb7185", glow: "#fda4af", hair: "#475569", blade: "#e2e8f0", aura: "#e11d48" },
    hunter_e:  { body: "#1e293b", trim: "#38bdf8", glow: "#7dd3fc", hair: "#334155", blade: "#e2e8f0", aura: "#0284c7" }
  };
  const p = palettes[theme] || palettes.hunter_e;
  const isMonarch = theme === "jinwoo" || theme === "dragon" || theme === "igris";

  return `
    <svg class="char-sprite" viewBox="0 0 84 90" width="56" height="62" style="${flip}filter:drop-shadow(0 0 9px ${p.glow}77);">
      <ellipse cx="42" cy="83" rx="24" ry="5" fill="${p.aura}44"/>
      ${isMonarch ? `<path d="M18 42 L26 24 L42 34 L58 24 L66 42 Z" fill="none" stroke="${p.glow}" stroke-width="1.6" opacity="0.7"/>` : ""}
      <path d="M22 45 L62 45 L68 79 L16 79 Z" fill="${p.body}" stroke="${p.trim}" stroke-width="2.2"/>
      <circle cx="42" cy="29" r="14" fill="#fde68a" stroke="${p.trim}" stroke-width="2"/>
      <path d="M26 27 Q42 7 58 27 Q49 18 42 21 Q35 18 26 27 Z" fill="${p.hair}"/>
      <circle cx="37" cy="30" r="2.5" fill="${p.glow}"/>
      <circle cx="48" cy="30" r="2.5" fill="${p.glow}"/>
      <line x1="65" y1="18" x2="65" y2="66" stroke="${p.blade}" stroke-width="3.5" stroke-linecap="round"/>
      <polygon points="65,8 59,20 71,20" fill="${p.glow}"/>
    </svg>
  `;
}

(function injectArenaStyles() {
  const style = document.createElement("style");
  style.textContent = `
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
    @media(max-width:680px){ .battlefield{grid-template-columns:1fr;} }
  `;
  document.head.appendChild(style);
})();

async function refreshGuildBoard() {
  try {
    const d = await api("/api/guild/list");
    guildBoard = d.guilds || [];
    guildInfo = d.currentGuild || null;
    renderGuild();
  } catch {}
}

async function enterGame() {
  const me = await api("/api/me");
  if (!me.user) {
    window.location.replace("/login.html");
    return;
  }
  const data = await api("/api/save");
  save = data.save;
  gates = data.gates || [];
  storyChapters = data.storyChapters || [];
  missions = data.missions || [];
  shopItems = data.shopItems || [];
  loginRewards = data.loginRewards || [];
  if (data.sellGoldMap) sellGoldMap = data.sellGoldMap;
  guildInfo = data.guild || null;
  if (!selectedHunterId && save.hunters.length) selectedHunterId = save.hunters[0].id;

  $("game").hidden = false;
  $("userBadge").textContent = me.user.username;
  $("welcome").textContent = "ยินดีต้อนรับ " + me.user.username;
  setCategory(activeCategory);
  setGachaBanner(activeGachaTab);
  render();
  refreshGuildBoard();
  connectSocket();
}

function getCurrentGate() {
  const idx = Math.max(0, Math.min(gates.length - 1, Number(save?.gateIndex) || 0));
  return gates[idx] || { rank: "E", title: "E-Rank Gate #1", danger: "HARD", recPower: 220 };
}

function getCurrentStory() {
  const idx = Math.max(0, Math.min(storyChapters.length - 1, Number(save?.storyIndex) || 0));
  return storyChapters[idx] || { chapter: "บทที่ 1", title: "วิหารคู่ขนานคาร์เทนอน", recPower: 290 };
}

function toggleHunterInTeam(hunterId) {
  if (!save) return;
  selectedHunterId = hunterId;
  save.team = save.team || [];
  const idx = save.team.indexOf(hunterId);
  if (idx >= 0) {
    if (save.team.length <= 1) {
      render();
      return toast("ต้องมีฮันเตอร์ในทีมอย่างน้อย 1 ตัว");
    }
    save.team.splice(idx, 1);
  } else {
    if (save.team.length >= 4) {
      render();
      return toast("ทีมเต็ม 4 ตัวแล้ว");
    }
    save.team.push(hunterId);
  }
  render();
}

async function levelUpHunter(hunterId, ev) {
  ev.stopPropagation();
  try {
    const d = await api("/api/hunter/levelup", {
      method: "POST",
      body: JSON.stringify({ hunterId })
    });
    save = d.save;
    render();
    toast(`อัพเลเวล ${d.hunter.name} เป็น Lv.${d.hunter.level} (PWR ${fmtNum(d.hunter.power)}) แล้ว!`);
  } catch (e) {
    toast(e.message);
  }
}

async function sellHunter(hunterId, ev) {
  ev.stopPropagation();
  try {
    const d = await api("/api/hunter/sell", {
      method: "POST",
      body: JSON.stringify({ hunterId })
    });
    save = d.save;
    if (!save.hunters.some((x) => x.id === selectedHunterId)) {
      selectedHunterId = save.hunters[0]?.id || null;
    }
    render();
    toast(`ขาย ${d.soldHunter.name} [${d.soldHunter.rarity}] รับ +${fmtNum(d.goldGain)} Gold`);
  } catch (e) {
    toast(e.message);
  }
}

async function toggleEquip(equipId) {
  const targetId = selectedHunterId || save?.team?.[0] || save?.hunters?.[0]?.id;
  if (!targetId) return toast("ไม่มีฮันเตอร์ให้สวมใส่");
  try {
    const d = await api("/api/equip/toggle", {
      method: "POST",
      body: JSON.stringify({ hunterId: targetId, equipId })
    });
    save = d.save;
    render();
    toast(`อัปเดตอุปกรณ์ของ ${d.hunter.name} (PWR ${fmtNum(d.hunter.power)}) แล้ว`);
  } catch (e) {
    toast(e.message);
  }
}

function renderTeamSlots() {
  const row = $("teamSlotsRow");
  const activeTeam = (save.team || []).map((id) => save.hunters.find((h) => h.id === id)).filter(Boolean);
  let html = "";
  for (let i = 0; i < 4; i++) {
    const h = activeTeam[i];
    if (h) {
      const pwr = calcHunterPower(h, save.inventory);
      html += `
        <div class="squad-slot filled" onclick="toggleHunterInTeam('${esc(h.id)}')">
          ${renderCharacterSprite(h.theme, false)}
          <b>${esc(h.name)}</b>
          <small>[${esc(h.rarity)}] Lv.${h.level || 1} · PWR ${fmtNum(pwr)}</small>
        </div>
      `;
    } else {
      html += `<div class="squad-slot"><small>SLOT ${i + 1}<br>ว่าง</small></div>`;
    }
  }
  row.innerHTML = html;
}

function renderHunterCards() {
  const q = ($("searchHunterInput")?.value || "").trim().toLowerCase();
  const roleF = $("filterRoleSelect")?.value || "ALL";
  const rarF = $("filterRaritySelect")?.value || "ALL";

  const filtered = save.hunters.filter((h) => {
    const matchName = !q || h.name.toLowerCase().includes(q) || h.role.toLowerCase().includes(q);
    const matchRole = roleF === "ALL" || h.role === roleF;
    const matchRar = rarF === "ALL" || h.rarity === rarF;
    return matchName && matchRole && matchRar;
  });

  if (!filtered.length) {
    $("hunterList").innerHTML = `<div class="hunter-card"><small class="card-sub">ไม่พบฮันเตอร์ตามเงื่อนไขที่ค้นหา</small></div>`;
    return;
  }

  const teamSet = new Set(save.team || []);
  $("hunterList").innerHTML = filtered
    .map((h) => {
      const inTeam = teamSet.has(h.id);
      const isSel = selectedHunterId === h.id;
      const lvCost = (h.level || 1) * 100;
      const sellPrice = sellGoldMap[h.rarity] || 60;
      const canSell = save.hunters.length > 1;
      const eff = getEffectiveStats(h, save.inventory);
      const pwr = calcHunterPower(h, save.inventory);
      const wName = save.inventory.find((x) => x.id === h.equipped?.weapon)?.name || "ไม่มี";
      const aName = save.inventory.find((x) => x.id === h.equipped?.armor)?.name || "ไม่มี";
      const skillText = h.skills ? h.skills.map((s) => s.name).join(" / ") : "โจมตีพื้นฐาน";
      return `
        <div class="hunter-card ${inTeam ? "in-squad" : ""} ${isSel ? "selected-target" : ""}">
          <div class="card-top" onclick="toggleHunterInTeam('${esc(h.id)}')">
            <div>${renderCharacterSprite(h.theme, false)}</div>
            <div class="card-meta">
              <div class="card-name">
                <span>${esc(h.name)}</span>
                ${inTeam ? '<span class="squad-tag">IN SQUAD</span>' : ""}
              </div>
              <div class="card-sub">${esc(h.role)} · Lv.${h.level || 1} · <b>PWR ${fmtNum(pwr)}</b></div>
              <div class="card-sub">HP ${fmtNum(eff.hp)} · ATK ${fmtNum(eff.atk)} · DEF ${fmtNum(eff.def)}</div>
            </div>
            <span class="rar-badge">${esc(h.rarity)}</span>
          </div>
          <div class="card-skills">
            <div><b>สกิล:</b> ${esc(skillText)}</div>
            <div><b>อาวุธ:</b> ${esc(wName)} · <b>เกราะ:</b> ${esc(aName)}</div>
            ${h.passive ? `<div class="passive-line">★ ${esc(h.passive.name)}: ${esc(h.passive.desc)}</div>` : ""}
          </div>
          <div class="card-foot-actions">
            <button type="button" class="btn btn-cyan" onclick="levelUpHunter('${esc(h.id)}', event)">อัพ Lv (${fmtNum(lvCost)}G)</button>
            <button type="button" class="btn btn-ghost" onclick="selectedHunterId='${esc(h.id)}';render();">ใส่อุปกรณ์</button>
            ${canSell ? `<button type="button" class="btn btn-ghost" onclick="sellHunter('${esc(h.id)}', event)">ขาย (+${fmtNum(sellPrice)}G)</button>` : ""}
          </div>
        </div>
      `;
    })
    .join("");
}

function renderEquipment() {
  const target = save.hunters.find((x) => x.id === selectedHunterId) || save.hunters[0];
  $("equipTargetLabel").textContent = target
    ? `${target.name} (Lv.${target.level || 1} · PWR ${fmtNum(calcHunterPower(target, save.inventory))})`
    : "ไม่มี";

  const equippedIds = new Set([target?.equipped?.weapon, target?.equipped?.armor].filter(Boolean));
  if (!save.inventory.length) {
    $("equipList").innerHTML = `<div class="equip-card"><small class="card-sub">ยังไม่มีอุปกรณ์ ไปที่หมวดกาชาอุปกรณ์เพื่อสุ่มได้เลย</small></div>`;
    return;
  }

  $("equipList").innerHTML = save.inventory
    .map((eq) => {
      const isEq = equippedIds.has(eq.id);
      const slotLabel = eq.slot === "weapon" ? "อาวุธ" : "เกราะ";
      return `
        <div class="equip-card ${isEq ? "equipped" : ""}">
          <div class="card-top" onclick="toggleEquip('${esc(eq.id)}')">
            <div class="card-meta">
              <div class="card-name">
                <span>${esc(eq.name)}</span>
                ${isEq ? '<span class="squad-tag">สวมใส่อยู่</span>' : ""}
              </div>
              <div class="card-sub">${slotLabel} · ATK +${eq.stats.atk} · DEF +${eq.stats.def} · HP +${eq.stats.hp}</div>
            </div>
            <span class="rar-badge">${esc(eq.rarity)}</span>
          </div>
        </div>
      `;
    })
    .join("");
}

function renderGateCards() {
  const curIdx = Number(save.gateIndex || 0);
  const tPower = calcTeamPower();
  $("gateCardsGrid").innerHTML = gates
    .map((g, i) => {
      const rec = Number(g.recPower || Math.round(220 * g.mult));
      const ready = tPower >= rec;
      return `
        <div class="gate-item ${i === curIdx ? "active" : ""}" data-gate-idx="${i}">
          <div class="gate-item-top">
            <b>${esc(g.title)}</b>
            <span class="gate-danger">${esc(g.danger)}</span>
          </div>
          <div class="gate-desc">${esc(g.subtitle)} · พลังแนะนำ: <b style="color:${ready ? "#34d399" : "#fbbf24"};">${fmtNum(rec)}</b> ${ready ? "(พร้อม)" : "(เสี่ยง)"}</div>
          <div class="gate-rew">+${fmtNum(g.goldBase)}G · +${fmtNum(g.expBase)} EXP · +${fmtNum(g.gemBase)} Gems</div>
        </div>
      `;
    })
    .join("");

  $("gateCardsGrid").querySelectorAll(".gate-item").forEach((el) => {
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

function renderStoryCards() {
  const curIdx = Number(save.storyIndex || 0);
  const tPower = calcTeamPower();
  $("storyCardsGrid").innerHTML = storyChapters
    .map((st, i) => {
      const rec = Number(st.recPower || 300);
      const ready = tPower >= rec;
      return `
        <div class="gate-item ${i === curIdx ? "active" : ""}" data-story-idx="${i}">
          <div class="gate-item-top">
            <b>${esc(st.chapter)}: ${esc(st.title)}</b>
            <span class="gate-danger">${esc(st.danger)}</span>
          </div>
          <div class="gate-desc">${esc(st.subtitle)} · พลังแนะนำ: <b style="color:${ready ? "#34d399" : "#fbbf24"};">${fmtNum(rec)}</b></div>
          <div class="gate-rew">+${fmtNum(st.goldBase)}G · +${fmtNum(st.expBase)} EXP · +${fmtNum(st.gemBase)} Gems</div>
        </div>
      `;
    })
    .join("");

  $("storyCardsGrid").querySelectorAll(".gate-item").forEach((el) => {
    el.onclick = async () => {
      try {
        const d = await api("/api/story/select", {
          method: "POST",
          body: JSON.stringify({ storyIndex: Number(el.dataset.storyIdx) })
        });
        save = d.save;
        render();
        toast(`เลือก ${d.story.chapter}: ${d.story.title} แล้ว`);
      } catch (e) {
        toast(e.message);
      }
    };
  });
}

function renderMissions() {
  const claimedSet = new Set(save.claimedMissions || []);
  $("missionList").innerHTML = missions
    .map((m) => {
      const cur = Number(save[m.statKey] || 0);
      const done = cur >= m.target;
      const claimed = claimedSet.has(m.id);
      const statusText = claimed
        ? "รับรางวัลแล้ว"
        : done
        ? `พร้อมรับ (${Math.min(cur, m.target)}/${m.target})`
        : `ความคืบหน้า ${Math.min(cur, m.target)}/${m.target}`;
      return `
        <div class="gate-item ${done && !claimed ? "active" : ""}" onclick="claimMission('${esc(m.id)}')">
          <div class="gate-item-top">
            <b>${esc(m.title)}</b>
            <span class="gate-danger" style="color:${claimed ? "#8b9bb8" : done ? "#34d399" : "#fbbf24"};">${esc(statusText)}</span>
          </div>
          <div class="gate-desc">${esc(m.desc)}</div>
          <div class="gate-rew">รางวัล: +${fmtNum(m.rewardGold)}G · +${fmtNum(m.rewardGems)} Gems</div>
        </div>
      `;
    })
    .join("");
}

async function claimMission(missionId) {
  try {
    const d = await api("/api/missions/claim", {
      method: "POST",
      body: JSON.stringify({ missionId })
    });
    save = d.save;
    render();
    toast(`รับรางวัลภารกิจ "${d.claimed.title}": +${fmtNum(d.claimed.rewardGold)}G · +${fmtNum(d.claimed.rewardGems)} Gems`);
  } catch (e) {
    toast(e.message);
  }
}

function renderArenaAndDaily() {
  $("dailyRunsLeft").textContent = save.dailyDungeonRunsLeft ?? 3;
  $("arenaGrid").innerHTML = [1, 2, 3, 4, 5]
    .map((t) => `
      <div class="gate-item" onclick="runArena(${t})">
        <div class="gate-item-top">
          <b>Arena Bracket #${t}</b>
          <span class="gate-danger" style="color:#34d399;">NO PERMADEATH</span>
        </div>
        <div class="gate-desc">ประลองฝีมือฮันเตอร์ (ไม่มีใครตายถาวร)</div>
        <div class="gate-rew">ชนะรับ +${fmtNum(180 * t)}G · +${fmtNum(6 * t)} Gems</div>
      </div>
    `)
    .join("");
}

function renderLoginAndShop() {
  $("loginStreak").textContent = save.loginStreak || 0;
  $("loginRewardList").innerHTML = loginRewards
    .map((r) => {
      const claimed = (save.loginStreak || 0) >= r.day;
      return `
        <div class="login-box ${claimed ? "claimed" : ""}">
          <b>${esc(r.label)}</b>
          <div>+${r.gold}G</div>
          <div>+${r.gems} Gems</div>
        </div>
      `;
    })
    .join("");

  $("shopList").innerHTML = shopItems
    .map((it) => `
      <div class="gate-item" onclick="buyShopItem('${esc(it.id)}')">
        <div class="gate-item-top">
          <b>${esc(it.name)}</b>
          <span class="gate-danger" style="color:#fbbf24;">${fmtNum(it.costGold)}G</span>
        </div>
        <div class="gate-desc">${esc(it.desc)}</div>
      </div>
    `)
    .join("");
}

function renderGuild() {
  $("guildStatusText").textContent = guildInfo
    ? `กิล: ${guildInfo.name} (Lv.${guildInfo.level} · EXP ${guildInfo.exp}/${guildInfo.level * 100} · สมาชิก ${guildInfo.memberCount} คน)`
    : "ยังไม่ได้สังกัดกิล — สร้างหรือเข้าร่วมกิลด้านล่าง";

  $("guildList").innerHTML = guildBoard.length
    ? guildBoard
        .map((g) => `
          <div class="guild-row">
            <div><b>${esc(g.name)}</b> <small class="card-sub">Lv.${g.level} · ${g.memberCount} คน</small></div>
            ${
              guildInfo?.id === g.id
                ? `<span class="squad-tag">กิลของคุณ</span>`
                : `<button type="button" class="btn btn-cyan" onclick="joinGuild(${g.id})">เข้าร่วม</button>`
            }
          </div>
        `)
        .join("")
    : `<div class="guild-row"><small class="card-sub">ยังไม่มีกิลในระบบ สร้างกิลแรกได้เลย</small></div>`;
}

function syncAutoButtonsLabel() {
  $("repeatGateBtn").textContent = autoMode === "GATE_REPEAT" ? "STOP GATE REPEAT" : "REPEAT AUTO (ด่านซ้ำ)";
  $("nextGateAutoBtn").textContent = autoMode === "GATE_NEXT" ? "STOP GATE NEXT" : "NEXT AUTO (ไปด่านถัดไป)";
  $("repeatStoryBtn").textContent = autoMode === "STORY_REPEAT" ? "STOP STORY REPEAT" : "REPEAT STORY (ซ้ำบท)";
  $("nextStoryAutoBtn").textContent = autoMode === "STORY_NEXT" ? "STOP STORY NEXT" : "NEXT STORY (บทถัดไป)";
}

function render() {
  const gate = getCurrentGate();
  const story = getCurrentStory();
  const teamLen = (save.team || []).length;
  const tPower = calcTeamPower();

  $("hudTeamPower").textContent = fmtNum(tPower);
  $("teamPower").textContent = fmtNum(tPower);
  $("gateTeamPower").textContent = fmtNum(tPower);
  $("selectedGateRecPower").textContent = fmtNum(gate.recPower || Math.round(220 * (gate.mult || 1)));
  $("activeStoryTitle").textContent = `${story.chapter}: ${story.title}`;
  $("selectedStoryLabel").textContent = `${story.chapter} — ${story.title}`;
  $("selectedStoryRecPower").textContent = fmtNum(story.recPower || 300);
  $("teamCount").textContent = teamLen + "/4";
  $("homeFloor").textContent = gate.title;
  $("floor").textContent = gate.title;
  $("deadCount").textContent = fmtNum(save.deadCount || 0);
  $("arenaWins").textContent = fmtNum(save.arenaWins || 0);
  $("level").textContent = fmtNum(save.level);
  $("exp").textContent = fmtNum(save.exp) + "/" + fmtNum(save.level * 100);
  $("gold").textContent = fmtNum(save.gold);
  $("gems").textContent = fmtNum(save.gems);
  $("hunterCount").textContent = fmtNum(save.hunters.length);
  $("rank").textContent = save.rank;

  if ($("ssrPityCount")) $("ssrPityCount").textContent = `${save.ssrPity || 0}/50`;
  if ($("urPityCount")) $("urPityCount").textContent = `${save.urPity || 0}/100`;
  if ($("autoSellModeSelect")) $("autoSellModeSelect").value = save.autoSellMode || "NONE";

  syncAutoButtonsLabel();
  renderTeamSlots();
  renderHunterCards();
  renderEquipment();
  renderGateCards();
  renderStoryCards();
  renderMissions();
  renderArenaAndDaily();
  renderLoginAndShop();
  renderGuild();
}

$("searchHunterInput").oninput = renderHunterCards;
$("filterRoleSelect").onchange = renderHunterCards;
$("filterRaritySelect").onchange = renderHunterCards;

$("autoSellModeSelect").onchange = async (e) => {
  try {
    const d = await api("/api/summon/autosell", {
      method: "POST",
      body: JSON.stringify({ autoSellMode: e.target.value })
    });
    save = d.save;
    render();
    toast("อัปเดตโหมดออโต้ขายตอนสุ่มแล้ว");
  } catch (err) {
    toast(err.message);
  }
};

$("saveTeamBtn").onclick = async () => {
  try {
    const d = await api("/api/team", { method: "POST", body: JSON.stringify({ teamIds: save.team }) });
    save = d.save;
    render();
    toast("บันทึกทีมเรียบร้อยแล้ว");
  } catch (e) {
    toast(e.message);
  }
};

async function rollGear(payWith) {
  try {
    const d = await api("/api/equip/roll", { method: "POST", body: JSON.stringify({ payWith }) });
    save = d.save;
    render();
    $("equipBanner").textContent = `✦ ได้รับ [${d.item.rarity}] ${d.item.name} (${d.item.slot === "weapon" ? "อาวุธ" : "เกราะ"}) ATK +${d.item.stats.atk} · DEF +${d.item.stats.def} · HP +${d.item.stats.hp}`;
    toast(`สุ่มได้ ${d.item.name}!`);
  } catch (e) {
    toast(e.message);
  }
}
$("rollEquipGemBtn").onclick = () => rollGear("gems");
$("rollEquipGoldBtn").onclick = () => rollGear("gold");

$("summonBtn").onclick = async () => {
  try {
    const d = await api("/api/summon", { method: "POST", body: "{}" });
    save = d.save;
    if (!d.autoSold) selectedHunterId = d.hero.id;
    render();
    const sk = d.hero.skills ? d.hero.skills.map((x) => x.name).join(", ") : "";
    if (d.autoSold) {
      $("summonResult").textContent = `♻ ออโต้ขาย [${d.hero.rarity}] ${d.hero.name} รับ +${fmtNum(d.autoGold)} Gold`;
      toast(`ออโต้ขาย ${d.hero.name} +${fmtNum(d.autoGold)}G`);
    } else {
      $("summonResult").textContent = `✦ [${d.hero.rarity}] ${d.hero.name} (${d.hero.role}) | สกิล: ${sk}`;
      toast(d.hero.rarity === "SECRET" ? `★ ได้ตัวละครลับ ${d.hero.name}!` : "อัญเชิญสำเร็จ");
    }
  } catch (e) {
    toast(e.message);
  }
};

async function buyShopItem(itemId) {
  try {
    const d = await api("/api/shop/buy", { method: "POST", body: JSON.stringify({ itemId }) });
    save = d.save;
    render();
    toast(d.rolled ? `ซื้อสำเร็จและสุ่มได้ ${d.rolled.name}!` : `ซื้อ ${d.bought.name} สำเร็จ`);
  } catch (e) {
    toast(e.message);
  }
}

$("claimLoginBtn").onclick = async () => {
  try {
    const d = await api("/api/login-reward/claim", { method: "POST", body: "{}" });
    save = d.save;
    render();
    toast(`รับรางวัล${d.claimed.label}: +${d.claimed.gold}G · +${d.claimed.gems} Gems`);
  } catch (e) {
    toast(e.message);
  }
};

$("createGuildBtn").onclick = async () => {
  try {
    const name = $("guildNameInput").value.trim();
    const d = await api("/api/guild/create", { method: "POST", body: JSON.stringify({ name }) });
    guildInfo = d.guild;
    $("guildNameInput").value = "";
    await refreshGuildBoard();
    toast(`สร้างกิล ${d.guild.name} สำเร็จ`);
  } catch (e) {
    toast(e.message);
  }
};

async function joinGuild(guildId) {
  try {
    const d = await api("/api/guild/join", { method: "POST", body: JSON.stringify({ guildId }) });
    guildInfo = d.guild;
    await refreshGuildBoard();
    toast(`เข้าร่วมกิล ${d.guild.name} แล้ว`);
  } catch (e) {
    toast(e.message);
  }
}

$("donateGuildBtn").onclick = async () => {
  try {
    const d = await api("/api/guild/donate", { method: "POST", body: "{}" });
    save = d.save;
    guildInfo = d.guild;
    render();
    await refreshGuildBoard();
    toast("บริจาค 200G ให้กิลเรียบร้อยแล้ว");
  } catch (e) {
    toast(e.message);
  }
};

function playBattleModal(data, onFinish) {
  const old = document.getElementById("battleArenaModal");
  if (old) old.remove();

  const modal = document.createElement("div");
  modal.id = "battleArenaModal";

  const renderFighter = (u, isEnemy) => `
    <div class="fighter-actor ${isEnemy ? "enemy" : ""}" id="unit_${u.instanceId}">
      ${renderCharacterSprite(u.theme, isEnemy)}
      <div style="font-weight:bold;font-size:12px;">${esc(u.name)}</div>
      <div class="hp-track"><div class="hp-bar" id="hpfill_${u.instanceId}" style="width:100%;"></div></div>
      <div class="hp-label" id="hptext_${u.instanceId}">${u.maxHp}/${u.maxHp}${u.shield > 0 ? ` (+โล่ ${u.shield})` : ""}</div>
    </div>
  `;

  modal.innerHTML = `
    <div class="arena-stage">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <h3 style="margin:0;">⚔ ${esc(data.battle.title)} · ${esc(data.battle.danger)}</h3>
        <button id="skipBattleBtn" class="btn btn-ghost" type="button">ข้าม</button>
      </div>
      <div class="battlefield">
        <div>
          <div style="font-size:12px;color:#38bdf8;margin-bottom:6px;">ทีมของคุณ ${data.battle.allowPermadeath ? "(ตายถาวร)" : "(ไม่ตายถาวร)"}</div>
          <div class="side-col">${data.battle.initialAllies.map((a) => renderFighter(a, false)).join("")}</div>
        </div>
        <div>
          <div style="font-size:12px;color:#f87171;margin-bottom:6px;">ฝ่ายตรงข้าม</div>
          <div class="side-col">${data.battle.initialEnemies.map((e) => renderFighter(e, true)).join("")}</div>
        </div>
      </div>
      <div id="arenaLog"></div>
      <div id="arenaResultBar" style="margin-top:12px;text-align:center;display:none;">
        <div id="arenaResultText" style="font-weight:bold;font-size:14px;margin-bottom:8px;"></div>
        <button id="closeArenaBtn" class="btn btn-crimson" type="button">ยืนยันผล</button>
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
      const cls = ev.attackerId.startsWith("enemy_") ? "anim-atk-enemy" : "anim-atk-ally";
      atkCard.classList.remove("anim-atk-ally", "anim-atk-enemy");
      void atkCard.offsetWidth;
      atkCard.classList.add(cls);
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

      const pct = Math.max(0, Math.min(100, (ev.targetHp / ev.targetMaxHp) * 100));
      const fill = document.getElementById("hpfill_" + ev.targetId);
      const txt = document.getElementById("hptext_" + ev.targetId);
      if (fill) {
        fill.style.width = pct + "%";
        fill.style.background = pct <= 25 ? "#ff4757" : pct <= 50 ? "#ffa502" : "#2ed573";
      }
      if (txt) {
        txt.textContent =
          ev.targetHp <= 0 && data.battle.allowPermadeath
            ? "DEAD (ตายถาวร)"
            : `${ev.targetHp}/${ev.targetMaxHp}${ev.targetShield > 0 ? ` (+โล่ ${ev.targetShield})` : ""}`;
      }
      if (ev.targetHp <= 0) {
        tgtCard.style.opacity = "0.35";
        tgtCard.style.filter = "grayscale(100%)";
      }
    }

    const line = document.createElement("div");
    line.textContent = "• " + ev.log;
    line.style.color = ev.log.includes("ตายถาวร") ? "#f87171" : ev.type === "heal" ? "#4ade80" : ev.type === "shield" ? "#38bdf8" : "#f8fafc";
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
    const dropText = data.droppedEquip ? ` · ดรอปอุปกรณ์: [${data.droppedEquip.rarity}] ${data.droppedEquip.name}` : "";
    if (data.win) {
      txt.style.color = "#4ade80";
      txt.textContent = `🎉 ชนะ! +${fmtNum(data.reward.gold)}G · +${fmtNum(data.reward.exp)} EXP · +${fmtNum(data.reward.gems)} Gems${dropText}${deadText}`;
    } else {
      txt.style.color = "#f87171";
      txt.textContent = `💀 พ่ายแพ้!${deadText}`;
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
    if (idx >= data.battle.events.length) return finishBattle();
    applyEvent(data.battle.events[idx++]);
    setTimeout(step, 420);
  };
  step();
}

function stopAuto() {
  autoMode = null;
  clearTimeout(autoTimer);
  syncAutoButtonsLabel();
}

async function runGateOnce(animate = true, repeatMode = false) {
  const curIdx = Number(save?.gateIndex || 0);
  const d = await api("/api/dungeon/clear", {
    method: "POST",
    body: JSON.stringify({ gateIndex: curIdx, repeatMode })
  });
  const commit = () => {
    save = d.save;
    if (!save.hunters.some((x) => x.id === selectedHunterId)) {
      selectedHunterId = save.hunters[0]?.id || null;
    }
    render();
  };
  if (animate) {
    await new Promise((resolve) => playBattleModal(d, () => { commit(); resolve(); }));
  } else {
    commit();
  }
  return d;
}

async function runStoryOnce(animate = true, repeatMode = false) {
  const curIdx = Number(save?.storyIndex || 0);
  const d = await api("/api/story/clear", {
    method: "POST",
    body: JSON.stringify({ storyIndex: curIdx, repeatMode })
  });
  const commit = () => {
    save = d.save;
    if (!save.hunters.some((x) => x.id === selectedHunterId)) {
      selectedHunterId = save.hunters[0]?.id || null;
    }
    render();
  };
  if (animate) {
    await new Promise((resolve) => playBattleModal(d, () => { commit(); resolve(); }));
  } else {
    commit();
  }
  return d;
}

function toggleAutoLoop(targetMode) {
  if (autoMode === targetMode) {
    stopAuto();
    return toast("หยุดโหมดออโต้แล้ว");
  }
  stopAuto();
  autoMode = targetMode;
  syncAutoButtonsLabel();
  toast("เริ่มโหมดออโต้ต่อเนื่อง");

  const tick = async () => {
    if (autoMode !== targetMode) return;
    try {
      const isStory = targetMode.startsWith("STORY");
      const isRepeat = targetMode.endsWith("REPEAT");
      const d = isStory ? await runStoryOnce(false, isRepeat) : await runGateOnce(false, isRepeat);

      if (!d.win || (d.battle.deadHunterNames && d.battle.deadHunterNames.length > 0)) {
        stopAuto();
        toast(d.battle.deadHunterNames?.length ? "หยุดออโต้: มีฮันเตอร์ตายถาวร!" : "หยุดออโต้: แพ้ในด่าน");
        return;
      }

      if (!isRepeat) {
        const atMax = isStory
          ? d.save.storyIndex >= storyChapters.length - 1
          : d.save.gateIndex >= gates.length - 1;
        if (atMax) {
          stopAuto();
          toast("เคลียร์ถึงด่านสูงสุดแล้ว!");
          return;
        }
      }

      autoTimer = setTimeout(tick, 650);
    } catch (e) {
      stopAuto();
      toast(e.message);
    }
  };
  tick();
}

$("clearDungeon").onclick = async () => {
  try {
    const d = await runGateOnce(true, false);
    toast(d.win ? `เคลียร์เกตสำเร็จ! +${fmtNum(d.reward.gold)}G` : "บุกเกตไม่สำเร็จ!");
  } catch (e) {
    toast(e.message);
  }
};

$("repeatGateBtn").onclick = () => toggleAutoLoop("GATE_REPEAT");
$("nextGateAutoBtn").onclick = () => toggleAutoLoop("GATE_NEXT");

$("clearStoryBtn").onclick = async () => {
  try {
    const d = await runStoryOnce(true, false);
    toast(d.win ? `เคลียร์สตอรี่ ${d.story.chapter} สำเร็จ!` : `ไม่ผ่านด่านสตอรี่ ${d.story.chapter}`);
  } catch (e) {
    toast(e.message);
  }
};

$("repeatStoryBtn").onclick = () => toggleAutoLoop("STORY_REPEAT");
$("nextStoryAutoBtn").onclick = () => toggleAutoLoop("STORY_NEXT");

$("dailyDungeonBtn").onclick = async () => {
  try {
    const d = await api("/api/daily-dungeon/run", { method: "POST", body: "{}" });
    playBattleModal(d, () => {
      save = d.save;
      if (!save.hunters.some((x) => x.id === selectedHunterId)) {
        selectedHunterId = save.hunters[0]?.id || null;
      }
      render();
      toast(d.win ? "เคลียร์ดันเจี้ยนรายวันสำเร็จ!" : "ดันเจี้ยนรายวันไม่สำเร็จ!");
    });
  } catch (e) {
    toast(e.message);
  }
};

async function runArena(tier) {
  try {
    const d = await api("/api/arena/fight", { method: "POST", body: JSON.stringify({ tier }) });
    playBattleModal(d, () => {
      save = d.save;
      render();
      toast(d.win ? `ชนะ Arena Bracket #${tier}!` : `แพ้ใน Arena Bracket #${tier}`);
    });
  } catch (e) {
    toast(e.message);
  }
}

$("logout").onclick = async () => {
  stopAuto();
  if (socket) socket.disconnect();
  await fetch("/api/logout", { method: "POST" });
  window.location.replace("/login.html");
};

function connectSocket() {
  if (socket) socket.disconnect();
  socket = io();
  socket.on("online", (users) => {
    $("onlineList").innerHTML =
      users.map((u) => `<span class="online-user">● ${esc(u)}</span>`).join("") || "ไม่มีผู้ใช้ออนไลน์";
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

enterGame().catch(() => {
  window.location.replace("/login.html");
});
