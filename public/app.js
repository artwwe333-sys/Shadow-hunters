const PLAYER_UNIT_ID = "player_self";

let activeCategory = "squad";
let activeGachaTab = "character"; // character | equip | skill
let activeBagTab = "equip"; // equip | potion | material | vault
let save = null;
let socket = null;
let gates = [];
let storyChapters = [];
let missions = [];
let shopItems = [];
let loginRewards = [];
let potionCatalog = [];
let materialCatalog = [];
let playerClasses = {};
let heroRatesPublic = [
  { rarity: "R", rate: "70%" },
  { rarity: "SR", rate: "24%" },
  { rarity: "SSR", rate: "5%" },
  { rarity: "UR", rate: "1%" }
];
let equipRatesPublic = [
  { rarity: "R", rate: "50%" },
  { rarity: "SR", rate: "30%" },
  { rarity: "SSR", rate: "15%" },
  { rarity: "UR", rate: "5%" }
];
let sellGoldMap = { R: 85, SR: 210, SSR: 520, UR: 1150, SECRET: 2500 };
let equipSellGoldMap = { R: 75, SR: 190, SSR: 480, UR: 1100 };
let guildInfo = null;
let guildBoard = [];
let selectedHunterId = PLAYER_UNIT_ID;
let selectedSmeltIds = new Set();

let autoMode = null;
let autoTimer = null;

const $ = (id) => document.getElementById(id);

function esc(s) {
  return String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function fmtNum(n) {
  if (typeof GameBalance !== "undefined" && typeof GameBalance.formatNumber === "function") {
    return GameBalance.formatNumber(n);
  }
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
    console.error("API 401 Error ที่เส้นทาง:", url);
    toast("⚠️ พบปัญหาเซสชันที่: " + url);
    // คอมเมนต์บรรทัดเด้งออกไว้ชั่วคราว เพื่อดูว่าตัวไหนพัง
    // window.location.replace("/login.html");
    throw new Error("401 ที่ " + url);
  }
  if (!r.ok) {
    throw new Error(d.error || "เกิดข้อผิดพลาด");
  }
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
  $("skillGachaBox").style.display = mode === "skill" ? "" : "none";
}

$("pickCharacterGachaBtn").onclick = () => setGachaBanner("character");
$("pickEquipGachaBtn").onclick = () => setGachaBanner("equip");
$("pickSkillGachaBtn").onclick = () => setGachaBanner("skill");

function setBagTab(tab) {
  activeBagTab = tab;
  $("bagEquipSection").style.display = tab === "equip" ? "" : "none";
  $("bagPotionSection").style.display = tab === "potion" ? "" : "none";
  $("bagMatSection").style.display = tab === "material" ? "" : "none";
  $("bagVaultSection").style.display = tab === "vault" ? "" : "none";

  $("bagTabEquipBtn").className = tab === "equip" ? "btn btn-cyan" : "btn btn-ghost";
  $("bagTabPotionBtn").className = tab === "potion" ? "btn btn-cyan" : "btn btn-ghost";
  $("bagTabMatBtn").className = tab === "material" ? "btn btn-cyan" : "btn btn-ghost";
  $("bagTabVaultBtn").className = tab === "vault" ? "btn btn-cyan" : "btn btn-ghost";
}

$("bagTabEquipBtn").onclick = () => setBagTab("equip");
$("bagTabPotionBtn").onclick = () => setBagTab("potion");
$("bagTabMatBtn").onclick = () => setBagTab("material");
$("bagTabVaultBtn").onclick = () => setBagTab("vault");

function getEffectiveEquipStats(eq) {
  const base = eq?.stats || { hp: 0, atk: 0, def: 0 };
  const plus = Math.max(0, Number(eq?.plus) || 0);
  const scale = typeof GameBalance !== "undefined"
    ? GameBalance.getEquipPlusMultiplier(plus)
    : (1 + plus * 0.16);

  return {
    hp: Math.round(Number(base.hp || 0) * scale),
    atk: Math.round(Number(base.atk || 0) * scale),
    def: Math.round(Number(base.def || 0) * scale)
  };
}

function getEffectiveStats(h, inventory = []) {
  if (h?.id === PLAYER_UNIT_ID && h.stats) {
    return { ...h.stats };
  }
  const base = h.stats || { hp: 125, atk: 26, def: 14, spd: 12 };

  const lvScale = typeof GameBalance !== "undefined"
    ? GameBalance.getLevelMultiplier(h.level)
    : (1 + ((h.level || 1) - 1) * 0.17);

  const starScale = typeof GameBalance !== "undefined"
    ? GameBalance.getStarMultiplier(h.stars)
    : (1 + (Math.max(1, Number(h.stars) || 1) - 1) * 0.18);

  let hp = Math.round(base.hp * lvScale * starScale);
  let atk = Math.round(base.atk * lvScale * starScale);
  let def = Math.round(base.def * lvScale * starScale);
  const spd = (base.spd || 12) + (Math.max(1, Number(h.stars) || 1) - 1);

  const equippedIds = [h.equipped?.weapon, h.equipped?.armor, h.equipped?.accessory].filter(Boolean);
  for (const eqId of equippedIds) {
    const eq = inventory.find((x) => x.id === eqId);
    if (eq) {
      const est = getEffectiveEquipStats(eq);
      hp += est.hp;
      atk += est.atk;
      def += est.def;
    }
  }
  return { hp, atk, def, spd };
}

function calcHunterPower(h, inventory = []) {
  const eff = getEffectiveStats(h, inventory);
  let rawPower = eff.hp * 0.4 + eff.atk * 2.5 + eff.def * 1.5 + eff.spd;

  if (typeof GameBalance !== "undefined" && save?.hunters) {
    rawPower *= GameBalance.calculateCodexMultiplier(save.hunters);
  }
  return Math.round(rawPower);
}

function getAllRoster() {
  if (!save) return [];
  const pUnit = save.playerUnit || {
    id: PLAYER_UNIT_ID,
    name: save.player?.nickname || "ตัวเรา",
    rarity: "SR",
    role: save.player?.className || "นักรบ",
    theme: "jinwoo",
    level: save.level || 1,
    stars: 1,
    isPlayer: true,
    equipped: save.player?.equipped || {}
  };
  return [pUnit, ...(save.hunters || [])];
}

function calcTeamPower() {
  if (!save) return 0;
  const map = new Map(getAllRoster().map((h) => [h.id, h]));
  return (save.team || [])
    .map((id) => map.get(id))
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
  potionCatalog = data.potionCatalog || [];
  materialCatalog = data.materialCatalog || [];
  playerClasses = data.playerClasses || {};
  if (Array.isArray(data.heroRatesPublic)) heroRatesPublic = data.heroRatesPublic;
  if (Array.isArray(data.equipRatesPublic)) equipRatesPublic = data.equipRatesPublic;
  if (data.sellGoldMap) sellGoldMap = data.sellGoldMap;
  if (data.equipSellGoldMap) equipSellGoldMap = data.equipSellGoldMap;
  guildInfo = data.guild || null;
  if (!selectedHunterId) selectedHunterId = PLAYER_UNIT_ID;

  $("game").hidden = false;
  $("userBadge").textContent = me.user.username;
  $("welcome").textContent = "ยินดีต้อนรับ " + me.user.username;
  setCategory(activeCategory);
  setGachaBanner(activeGachaTab);
  setBagTab(activeBagTab);
  render();
  refreshGuildBoard();
  connectSocket();
}

function getCurrentGate() {
  const idx = Math.max(0, Math.min(gates.length - 1, Number(save?.gateIndex) || 0));
  return gates[idx] || { rank: "E", title: "E-Rank Gate #1", danger: "NORMAL-HARD", recPower: 170 };
}

function getCurrentStory() {
  const idx = Math.max(0, Math.min(storyChapters.length - 1, Number(save?.storyIndex) || 0));
  return storyChapters[idx] || { chapter: "บทที่ 1", title: "วิหารคู่ขนานคาร์เทนอน", recPower: 220 };
}

function toggleHunterInTeam(hunterId) {
  if (!save) return;
  selectedHunterId = hunterId;
  if (hunterId === PLAYER_UNIT_ID) {
    render();
    return toast("ตัวเราอยู่ในทีมเสมอและถอดออกไม่ได้");
  }
  save.team = save.team || [PLAYER_UNIT_ID];
  const idx = save.team.indexOf(hunterId);
  if (idx >= 0) {
    save.team.splice(idx, 1);
  } else {
    if (save.team.length >= 5) {
      render();
      return toast("ทีมเต็ม 5 ช่องแล้ว (ตัวเรา 1 + ลูกทีม 4)");
    }
    save.team.push(hunterId);
  }
  render();
}

// ================= ตัวเรา / คลาส / คลาสลับ / สกิล =================
$("playerClassSelect").onchange = async (e) => {
  try {
    const d = await api("/api/player/class", {
      method: "POST",
      body: JSON.stringify({ className: e.target.value })
    });
    save = d.save;
    render();
    toast(`เปลี่ยนคลาสเป็น ${save.player.className} แล้ว`);
  } catch (err) {
    toast(err.message);
  }
};

$("promoteClassBtn").onclick = async () => {
  try {
    const d = await api("/api/player/class/promote", { method: "POST", body: "{}" });
    save = d.save;
    render();
    toast(`พัฒนาคลาสเป็นขั้น ${save.player.classTier} แล้ว!`);
  } catch (e) {
    toast(e.message);
  }
};

$("toggleSecretClassBtn").onclick = async () => {
  try {
    const d = await api("/api/player/secret-class/toggle", { method: "POST", body: "{}" });
    save = d.save;
    render();
    toast(save.player.useSecretClass ? "เปิดใช้งานคลาสลับแล้ว!" : "กลับสู่คลาสปกติ");
  } catch (e) {
    toast(e.message);
  }
};

async function togglePlayerSkill(uid) {
  try {
    const d = await api("/api/player/skill/toggle", {
      method: "POST",
      body: JSON.stringify({ uid })
    });
    save = d.save;
    render();
  } catch (e) {
    toast(e.message);
  }
}

$("autoEquipSkillBtn").onclick = async () => {
  try {
    const d = await api("/api/player/skill/auto-equip", { method: "POST", body: "{}" });
    save = d.save;
    render();
    toast("ใส่สกิลที่ดีที่สุดให้ตัวเรา (สูงสุด 3 ช่อง) แล้ว");
  } catch (e) {
    toast(e.message);
  }
};

$("autoSellSkillSelect").onchange = async (e) => {
  try {
    const d = await api("/api/player/skill/autosell", {
      method: "POST",
      body: JSON.stringify({ autoSellSkillRarity: e.target.value })
    });
    save = d.save;
    render();
    toast("อัปเดตโหมดออโต้ขายสกิลตัวเราแล้ว");
  } catch (err) {
    toast(err.message);
  }
};

function renderPlayerSection() {
  if (!save?.player) return;
  const p = save.player;
  const clsCfg = playerClasses[p.className] || {};
  const secretCfg = clsCfg.secretClass || {};
  const isSecretUnlocked = Boolean(save.playerUnit?.secretUnlocked);

  $("playerClassSelect").value = p.className || "นักรบ";
  const nextCost = (p.classTier || 1) * 350;
  $("promoteClassBtn").textContent =
    (p.classTier || 1) >= 5 ? "ขั้นคลาสสูงสุด" : `พัฒนาขั้นคลาส (${fmtNum(nextCost)}G)`;

  $("playerClassSummary").textContent =
    `คลาส: ${p.className} ขั้น ${p.classTier || 1} · คลาสลับ "${secretCfg.name || "-"}" (${
      isSecretUnlocked ? (p.useSecretClass ? "กำลังใช้งาน" : "ปลดล็อกแล้ว") : "ยังไม่ปลดล็อก"
    })`;
  $("playerSecretReq").textContent = `เงื่อนไขคลาสลับ: ${secretCfg.reqText || "-"}`;

  const eqIds = p.equippedSkillIds || [];
  const equippedList = eqIds
    .map((id) => (p.skills || []).find((s) => s.uid === id))
    .filter(Boolean);

  let slotHtml = "";
  for (let i = 0; i < 3; i++) {
    const sk = equippedList[i];
    if (sk) {
      slotHtml += `
        <div class="squad-slot filled" onclick="togglePlayerSkill('${esc(sk.uid)}')">
          <b>[${esc(sk.rarity)}] ${esc(sk.name)}</b>
          <small>${esc(sk.desc)} · คลิกเพื่อถอด</small>
        </div>
      `;
    } else {
      slotHtml += `<div class="squad-slot"><small>SKILL SLOT ${i + 1}<br>ว่าง (ใส่ได้สูงสุด 3)</small></div>`;
    }
  }
  $("playerEquippedSkillsRow").innerHTML = slotHtml;

  const eqSet = new Set(eqIds);
  $("playerOwnedSkillsList").innerHTML = (p.skills || [])
    .map((sk) => {
      const active = eqSet.has(sk.uid);
      return `
        <div class="equip-card ${active ? "equipped" : ""}">
          <div class="card-meta">
            <div class="card-name">
              <span>${esc(sk.name)}</span>
              ${active ? '<span class="squad-tag">สวมใส่อยู่</span>' : ""}
            </div>
            <div class="card-sub">${esc(sk.desc)}</div>
          </div>
          <span class="rar-badge">${esc(sk.rarity)}</span>
          <div class="card-foot-actions">
            <button type="button" class="btn btn-cyan" onclick="togglePlayerSkill('${esc(sk.uid)}')">${
              active ? "ถอดสกิล" : "ใส่สกิล"
            }</button>
          </div>
        </div>
      `;
    })
    .join("");
}

// ================= ทีม / ฮันเตอร์ / อัพดาว / ขาย =================
$("autoSquadBtn").onclick = async () => {
  try {
    const d = await api("/api/team/auto", { method: "POST", body: "{}" });
    save = d.save;
    render();
    toast(`จัดทีมอัตโนมัติสำเร็จ! พลังทีมรวม ${fmtNum(calcTeamPower())}`);
  } catch (e) {
    toast(e.message);
  }
};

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

async function starUpHunter(hunterId, ev) {
  ev.stopPropagation();
  try {
    const d = await api("/api/hunter/starup", {
      method: "POST",
      body: JSON.stringify({ hunterId })
    });
    save = d.save;
    render();
    toast(`อัพดาว ${d.hunter.name} เป็น ${d.hunter.stars}★ สำเร็จ!`);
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
      selectedHunterId = PLAYER_UNIT_ID;
    }
    render();
    toast(`ขาย ${d.soldHunter.name} [${d.soldHunter.rarity}] รับ +${fmtNum(d.goldGain)} Gold`);
  } catch (e) {
    toast(e.message);
  }
}

// ================= อุปกรณ์ (3 ช่อง / ตีบวกแตก-ไม่แตก / หลอม / คลัง) =================
async function sellEquipment(equipId, ev) {
  ev.stopPropagation();
  try {
    const d = await api("/api/equip/sell", {
      method: "POST",
      body: JSON.stringify({ equipId })
    });
    selectedSmeltIds.delete(equipId);
    save = d.save;
    render();
    toast(`ขายอุปกรณ์ ${d.soldEquip.name} [${d.soldEquip.rarity}] รับ +${fmtNum(d.goldGain)} Gold`);
  } catch (e) {
    toast(e.message);
  }
}

async function enhanceEquipment(equipId, ev) {
  ev.stopPropagation();
  try {
    const d = await api("/api/equip/enhance", {
      method: "POST",
      body: JSON.stringify({ equipId })
    });
    if (d.status === "BROKEN") selectedSmeltIds.delete(equipId);
    save = d.save;
    render();
    if (d.status === "SUCCESS") {
      toast(`ตีบวกสำเร็จ! ${d.item.name} +${d.item.plus}`);
    } else if (d.status === "BROKEN") {
      toast(`อุปกรณ์แตกสลาย! ได้รับเศษเงาบริสุทธิ์ +1`);
    } else {
      toast(`ตีบวกไม่ติด แต่ ${d.item.name} +${d.item.plus} ไม่แตก`);
    }
  } catch (e) {
    toast(e.message);
  }
}

function toggleSelectSmelt(equipId, ev) {
  ev.stopPropagation();
  if (selectedSmeltIds.has(equipId)) {
    selectedSmeltIds.delete(equipId);
  } else {
    if (selectedSmeltIds.size >= 3) return toast("เลือกหลอมได้สูงสุด 3 ชิ้น");
    selectedSmeltIds.add(equipId);
  }
  renderBagSections();
}

$("smeltSelectedBtn").onclick = async () => {
  try {
    const equipIds = [...selectedSmeltIds];
    const d = await api("/api/equip/smelt", {
      method: "POST",
      body: JSON.stringify({ equipIds })
    });
    selectedSmeltIds.clear();
    save = d.save;
    render();
    toast(`หลอมสำเร็จ! ได้รับ [${d.forged.rarity}] ${d.forged.name}`);
  } catch (e) {
    toast(e.message);
  }
};

async function moveVaultItem(kind, direction, itemId, ev) {
  if (ev) ev.stopPropagation();
  try {
    const d = await api("/api/vault/move", {
      method: "POST",
      body: JSON.stringify({ kind, direction, itemId })
    });
    selectedSmeltIds.delete(itemId);
    save = d.save;
    render();
    toast(direction === "TO_VAULT" ? "ย้ายเข้าที่เก็บข้อมูลแล้ว" : "นำออกจากที่เก็บข้อมูลแล้ว");
  } catch (e) {
    toast(e.message);
  }
}

async function toggleEquip(equipId) {
  const targetId = selectedHunterId || PLAYER_UNIT_ID;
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

$("autoEquipBtn").onclick = async () => {
  const targetId = selectedHunterId || PLAYER_UNIT_ID;
  try {
    const d = await api("/api/equip/auto", {
      method: "POST",
      body: JSON.stringify({ hunterId: targetId })
    });
    save = d.save;
    render();
    toast(`สวมใส่อุปกรณ์อัตโนมัติให้ ${d.hunter.name} (PWR ${fmtNum(d.hunter.power)}) แล้ว`);
  } catch (e) {
    toast(e.message);
  }
};

async function usePotion(potionId) {
  const targetId = selectedHunterId || PLAYER_UNIT_ID;
  try {
    const d = await api("/api/bag/potion/use", {
      method: "POST",
      body: JSON.stringify({ potionId, hunterId: targetId })
    });
    save = d.save;
    render();
    toast(`ใช้ ${d.potion.name} ให้ ${d.hunter.name} แล้ว`);
  } catch (e) {
    toast(e.message);
  }
}

async function salvageMaterial(materialId) {
  try {
    const d = await api("/api/bag/material/salvage", {
      method: "POST",
      body: JSON.stringify({ materialId })
    });
    save = d.save;
    render();
    toast(`แปรรูป ${d.material.name} รับ +${fmtNum(d.goldGain)} Gold`);
  } catch (e) {
    toast(e.message);
  }
}

function renderTeamSlots() {
  const row = $("teamSlotsRow");
  const rosterMap = new Map(getAllRoster().map((h) => [h.id, h]));
  const activeTeam = (save.team || []).map((id) => rosterMap.get(id)).filter(Boolean);
  let html = "";
  for (let i = 0; i < 5; i++) {
    const h = activeTeam[i];
    if (h) {
      const pwr = calcHunterPower(h, save.inventory);
      const isSelf = h.id === PLAYER_UNIT_ID;
      html += `
        <div class="squad-slot filled" onclick="toggleHunterInTeam('${esc(h.id)}')">
          ${renderCharacterSprite(h.theme, false)}
          <b>${esc(h.name)}</b>
          <small>[${esc(h.rarity)}] ${h.stars || 1}★ · Lv.${h.level || 1} · PWR ${fmtNum(pwr)}${
            isSelf ? " · ตัวเรา" : ""
          }</small>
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
  const dupeCountMap = new Map();
  save.hunters.forEach((x) => {
    dupeCountMap.set(x.charId, (dupeCountMap.get(x.charId) || 0) + 1);
  });

  $("hunterList").innerHTML = filtered
    .map((h) => {
      const inTeam = teamSet.has(h.id);
      const isSel = selectedHunterId === h.id;
      const lvCost = (h.level || 1) * 85;
      const sellPrice = sellGoldMap[h.rarity] || 85;
      const eff = getEffectiveStats(h, save.inventory);
      const pwr = calcHunterPower(h, save.inventory);
      const wName = save.inventory.find((x) => x.id === h.equipped?.weapon)?.name || "ไม่มี";
      const aName = save.inventory.find((x) => x.id === h.equipped?.armor)?.name || "ไม่มี";
      const accName = save.inventory.find((x) => x.id === h.equipped?.accessory)?.name || "ไม่มี";
      const skillText = h.skills ? h.skills.map((s) => s.name).join(" / ") : "โจมตีพื้นฐาน";
      const hasDupe = (dupeCountMap.get(h.charId) || 0) >= 2 && (h.stars || 1) < 5;
      const starCost = (h.stars || 1) * 200;

      return `
        <div class="hunter-card ${inTeam ? "in-squad" : ""} ${isSel ? "selected-target" : ""}">
          <div class="card-top" onclick="toggleHunterInTeam('${esc(h.id)}')">
            <div>${renderCharacterSprite(h.theme, false)}</div>
            <div class="card-meta">
              <div class="card-name">
                <span>${esc(h.name)}</span>
                ${inTeam ? '<span class="squad-tag">IN SQUAD</span>' : ""}
              </div>
              <div class="card-sub">${esc(h.role)} · ${h.stars || 1}★ · Lv.${h.level || 1} · <b>PWR ${fmtNum(pwr)}</b></div>
              <div class="card-sub">HP ${fmtNum(eff.hp)} · ATK ${fmtNum(eff.atk)} · DEF ${fmtNum(eff.def)}</div>
            </div>
            <span class="rar-badge">${esc(h.rarity)}</span>
          </div>
          <div class="card-skills">
            <div><b>สกิล:</b> ${esc(skillText)}</div>
            <div><b>อาวุธ:</b> ${esc(wName)} · <b>เกราะ:</b> ${esc(aName)} · <b>ประดับ:</b> ${esc(accName)}</div>
            ${h.passive ? `<div class="passive-line">★ ${esc(h.passive.name)}: ${esc(h.passive.desc)}</div>` : ""}
          </div>
          <div class="card-foot-actions" style="flex-wrap:wrap;">
            <button type="button" class="btn btn-cyan" onclick="levelUpHunter('${esc(h.id)}', event)">อัพ Lv (${fmtNum(lvCost)}G)</button>
            ${
              hasDupe
                ? `<button type="button" class="btn btn-crimson" onclick="starUpHunter('${esc(h.id)}', event)">อัพดาว (${fmtNum(starCost)}G)</button>`
                : ""
            }
            <button type="button" class="btn btn-ghost" onclick="selectedHunterId='${esc(h.id)}';render();">เลือกเป้า</button>
            <button type="button" class="btn btn-ghost" onclick="moveVaultItem('hunter','TO_VAULT','${esc(h.id)}', event)">เก็บคลัง</button>
            <button type="button" class="btn btn-ghost" onclick="sellHunter('${esc(h.id)}', event)">ขาย (+${fmtNum(sellPrice)}G)</button>
          </div>
        </div>
      `;
    })
    .join("");
}

function renderBagSections() {
  const roster = getAllRoster();
  const target = roster.find((x) => x.id === selectedHunterId) || roster[0];
  $("equipTargetLabel").textContent = target
    ? `${target.name} (Lv.${target.level || 1} · PWR ${fmtNum(calcHunterPower(target, save.inventory))})`
    : "ไม่มี";

  $("smeltSelectedBtn").textContent = `หลอมอุปกรณ์ที่เลือก (${selectedSmeltIds.size}/3)`;

  const qEq = ($("searchEquipInput")?.value || "").trim().toLowerCase();
  const slotF = $("filterEquipSlotSelect")?.value || "ALL";
  const rarEqF = $("filterEquipRaritySelect")?.value || "ALL";

  const allEquippedIds = new Set();
  if (save.player?.equipped) {
    ["weapon", "armor", "accessory"].forEach((sl) => {
      if (save.player.equipped[sl]) allEquippedIds.add(save.player.equipped[sl]);
    });
  }
  save.hunters.forEach((h) => {
    ["weapon", "armor", "accessory"].forEach((sl) => {
      if (h.equipped?.[sl]) allEquippedIds.add(h.equipped[sl]);
    });
  });
  const targetEqIds = new Set(
    [target?.equipped?.weapon, target?.equipped?.armor, target?.equipped?.accessory].filter(Boolean)
  );

  const filteredEq = save.inventory.filter((eq) => {
    const matchName = !qEq || eq.name.toLowerCase().includes(qEq);
    const matchSlot = slotF === "ALL" || eq.slot === slotF;
    const matchRar = rarEqF === "ALL" || eq.rarity === rarEqF;
    return matchName && matchSlot && matchRar;
  });

  if (!filteredEq.length) {
    $("equipList").innerHTML = `<div class="equip-card"><small class="card-sub">ไม่พบอุปกรณ์ตามเงื่อนไขที่ค้นหา</small></div>`;
  } else {
    $("equipList").innerHTML = filteredEq
      .map((eq) => {
        const isEqOnTarget = targetEqIds.has(eq.id);
        const isEqAnywhere = allEquippedIds.has(eq.id);
        const isSmeltSel = selectedSmeltIds.has(eq.id);
        const slotLabel =
          eq.slot === "weapon" ? "อาวุธ" : eq.slot === "armor" ? "เกราะ" : "เครื่องประดับ";
        const sellPrice = equipSellGoldMap[eq.rarity] || 75;
        const plus = Number(eq.plus) || 0;
        const enhCost = (plus + 1) * 140;
        const est = getEffectiveEquipStats(eq);
        const breakRule = plus >= 6 ? "เสี่ยงแตก" : "ไม่แตก";

        return `
          <div class="equip-card ${isEqOnTarget ? "equipped" : ""}">
            <div class="card-top" onclick="toggleEquip('${esc(eq.id)}')">
              <div class="card-meta">
                <div class="card-name">
                  <span>${esc(eq.name)} ${plus > 0 ? `+${plus}` : ""}</span>
                  ${isEqOnTarget ? '<span class="squad-tag">สวมใส่อยู่</span>' : ""}
                </div>
                <div class="card-sub">${slotLabel} · ATK +${est.atk} · DEF +${est.def} · HP +${est.hp}</div>
                <div class="card-sub">กฎตีบวก: ${breakRule} (${plus}/12)</div>
              </div>
              <span class="rar-badge">${esc(eq.rarity)}</span>
            </div>
            <div class="card-foot-actions" style="flex-wrap:wrap;">
              ${
                plus < 12
                  ? `<button type="button" class="btn btn-cyan" onclick="enhanceEquipment('${esc(eq.id)}', event)">ตีบวก (${fmtNum(enhCost)}G)</button>`
                  : ""
              }
              ${
                !isEqAnywhere
                  ? `<button type="button" class="btn btn-ghost" onclick="toggleSelectSmelt('${esc(eq.id)}', event)">${
                      isSmeltSel ? "ยกเลิกหลอม" : "เลือกหลอม"
                    }</button>
                    <button type="button" class="btn btn-ghost" onclick="moveVaultItem('equip','TO_VAULT','${esc(eq.id)}', event)">เก็บคลัง</button>
                    <button type="button" class="btn btn-ghost" onclick="sellEquipment('${esc(eq.id)}', event)">ขาย (+${fmtNum(sellPrice)}G)</button>`
                  : ""
              }
            </div>
          </div>
        `;
      })
      .join("");
  }

  $("potionList").innerHTML = potionCatalog
    .map((p) => {
      const cnt = Number(save.potions?.[p.itemId] || 0);
      return `
        <div class="equip-card">
          <div class="card-meta">
            <div class="card-name">
              <span>${esc(p.name)}</span>
              <span class="squad-tag">x${fmtNum(cnt)}</span>
            </div>
            <div class="card-sub">${esc(p.desc)}</div>
          </div>
          <div class="card-foot-actions">
            <button type="button" class="btn btn-cyan" ${cnt <= 0 ? "disabled" : ""} onclick="usePotion('${esc(p.itemId)}')">ใช้กับเป้าหมาย (+${p.lvGain} Lv)</button>
          </div>
        </div>
      `;
    })
    .join("");

  $("materialList").innerHTML = materialCatalog
    .map((m) => {
      const cnt = Number(save.materials?.[m.itemId] || 0);
      return `
        <div class="equip-card">
          <div class="card-meta">
            <div class="card-name">
              <span>${esc(m.name)}</span>
              <span class="squad-tag">x${fmtNum(cnt)}</span>
            </div>
            <div class="card-sub">${esc(m.desc)}</div>
          </div>
          <div class="card-foot-actions">
            <button type="button" class="btn btn-ghost" ${cnt <= 0 ? "disabled" : ""} onclick="salvageMaterial('${esc(m.itemId)}')">แปรรูป (+${fmtNum(m.goldValue)}G)</button>
          </div>
        </div>
      `;
    })
    .join("");

  const vHunters = save.vault?.hunters || [];
  $("vaultHunterList").innerHTML = vHunters.length
    ? vHunters
        .map(
          (h) => `
          <div class="equip-card">
            <div class="card-meta">
              <div class="card-name"><span>${esc(h.name)}</span></div>
              <div class="card-sub">${esc(h.role)} · ${h.stars || 1}★ · Lv.${h.level || 1}</div>
            </div>
            <span class="rar-badge">${esc(h.rarity)}</span>
            <div class="card-foot-actions">
              <button type="button" class="btn btn-cyan" onclick="moveVaultItem('hunter','TO_BAG','${esc(h.id)}', event)">นำออกจากคลัง</button>
            </div>
          </div>
        `
        )
        .join("")
    : `<div class="equip-card"><small class="card-sub">ไม่มีฮันเตอร์ในที่เก็บข้อมูล</small></div>`;

  const vEquips = save.vault?.inventory || [];
  $("vaultEquipList").innerHTML = vEquips.length
    ? vEquips
        .map(
          (eq) => `
          <div class="equip-card">
            <div class="card-meta">
              <div class="card-name"><span>${esc(eq.name)} ${eq.plus ? `+${eq.plus}` : ""}</span></div>
              <div class="card-sub">${esc(eq.slot)} · ATK +${eq.stats?.atk || 0} · DEF +${eq.stats?.def || 0}</div>
            </div>
            <span class="rar-badge">${esc(eq.rarity)}</span>
            <div class="card-foot-actions">
              <button type="button" class="btn btn-cyan" onclick="moveVaultItem('equip','TO_BAG','${esc(eq.id)}', event)">นำออกจากคลัง</button>
            </div>
          </div>
        `
        )
        .join("")
    : `<div class="equip-card"><small class="card-sub">ไม่มีอุปกรณ์ในที่เก็บข้อมูล</small></div>`;
}

function renderGateCards() {
  const curIdx = Number(save.gateIndex || 0);
  const tPower = calcTeamPower();
  $("gateCardsGrid").innerHTML = gates
    .map((g, i) => {
      const rec = Number(g.recPower || Math.round(170 * g.mult));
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
      const rec = Number(st.recPower || 220);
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
  const tFloor = Number(save.towerFloor || 1);
  $("hudTowerFloor").textContent = `${tFloor}F`;
  $("towerFloorLabel").textContent = `ชั้นที่ ${tFloor}`;
  $("towerRecPower").textContent = fmtNum(180 + (tFloor - 1) * 260);

  $("dailyRunsLeft").textContent = save.dailyDungeonRunsLeft ?? 3;
  $("arenaGrid").innerHTML = [1, 2, 3, 4, 5]
    .map((t) => `
      <div class="gate-item" onclick="runArena(${t})">
        <div class="gate-item-top">
          <b>Arena Bracket #${t}</b>
          <span class="gate-danger" style="color:#34d399;">NO PERMADEATH</span>
        </div>
        <div class="gate-desc">ประลองฝีมือฮันเตอร์ (ไม่มีใครตายถาวร)</div>
        <div class="gate-rew">ชนะรับ +${fmtNum(220 * t)}G · +${fmtNum(8 * t)} Gems</div>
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
  $("autoSummonBtn").textContent = autoMode === "SUMMON_HERO" ? "STOP AUTO SUMMON" : "AUTO SUMMON";
  $("autoEquipGemBtn").textContent = autoMode === "SUMMON_EQUIP_GEMS" ? "STOP AUTO GEAR" : "AUTO GEAR (GEMS)";
  $("autoEquipGoldBtn").textContent = autoMode === "SUMMON_EQUIP_GOLD" ? "STOP AUTO GOLD" : "AUTO GEAR (GOLD)";
  $("autoSkillBtn").textContent = autoMode === "SUMMON_SKILL" ? "STOP AUTO SKILL" : "AUTO SKILL";
}

function renderRatesLines() {
  if ($("heroRatesLine")) {
    $("heroRatesLine").textContent =
      "เรทตัวละคร: " + heroRatesPublic.map((x) => `${x.rarity} ${x.rate}`).join(" · ");
  }
  if ($("equipRatesLine")) {
    $("equipRatesLine").textContent =
      "เรทอุปกรณ์: " + equipRatesPublic.map((x) => `${x.rarity} ${x.rate}`).join(" · ");
  }
}

function render() {
  const gate = getCurrentGate();
  const story = getCurrentStory();
  const teamLen = (save.team || []).length;
  const tPower = calcTeamPower();

  $("hudTeamPower").textContent = fmtNum(tPower);
  $("teamPower").textContent = fmtNum(tPower);
  $("gateTeamPower").textContent = fmtNum(tPower);
  $("selectedGateRecPower").textContent = fmtNum(gate.recPower || Math.round(170 * (gate.mult || 1)));
  $("activeStoryTitle").textContent = `${story.chapter}: ${story.title}`;
  $("selectedStoryLabel").textContent = `${story.chapter} — ${story.title}`;
  $("selectedStoryRecPower").textContent = fmtNum(story.recPower || 220);
  $("teamCount").textContent = teamLen + "/5";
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
  if ($("autoSellEquipSelect")) $("autoSellEquipSelect").value = save.autoSellEquipMode || "NONE";
  if ($("autoSellSkillSelect")) {
    $("autoSellSkillSelect").value = save.player?.autoSellSkillRarity || "NONE";
  }

  renderRatesLines();
  syncAutoButtonsLabel();
  renderPlayerSection();
  if ($("synergyCodexBar")) {
    const rosterMap = new Map(getAllRoster().map((h) => [h.id, h]));
    const activeSquad = (save.team || []).map((id) => rosterMap.get(id)).filter(Boolean);
    const synText = getSynergySummaryText(activeSquad) || "จัดทีมตามคลาสหรือใส่ลูกทีมเพื่อรับบัฟ Synergy";
    const codexPct = typeof GameBalance !== "undefined" && GameBalance.calculateCodexBonus
      ? GameBalance.calculateCodexBonus((save.hunters || []).map((h) => h.charId || h.id))
      : 0;
    $("synergyCodexBar").textContent = `✦ ${synText} · โบนัสสมุดภาพ Codex: +${codexPct}% พลังทั้งไอดี`;
  }
  renderTeamSlots();
  renderHunterCards();
  renderBagSections();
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
$("searchEquipInput").oninput = renderBagSections;
$("filterEquipSlotSelect").onchange = renderBagSections;
$("filterEquipRaritySelect").onchange = renderBagSections;

$("autoSellModeSelect").onchange = async (e) => {
  try {
    const d = await api("/api/summon/autosell", {
      method: "POST",
      body: JSON.stringify({ autoSellMode: e.target.value })
    });
    save = d.save;
    render();
    toast("อัปเดตโหมดออโต้ขายตัวละครแล้ว");
  } catch (err) {
    toast(err.message);
  }
};

$("autoSellEquipSelect").onchange = async (e) => {
  try {
    const d = await api("/api/equip/autosell", {
      method: "POST",
      body: JSON.stringify({ autoSellEquipMode: e.target.value })
    });
    save = d.save;
    render();
    toast("อัปเดตโหมดออโต้ขายอุปกรณ์แล้ว");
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

async function rollGearBatch(payWith, count = 1) {
  try {
    const d = await api("/api/equip/roll", {
      method: "POST",
      body: JSON.stringify({ payWith, count })
    });
    save = d.save;
    render();
    if (count === 1) {
      if (d.autoSold) {
        $("equipBanner").textContent = `♻ ออโต้ขาย [${d.item.rarity}] ${d.item.name} รับ +${fmtNum(d.autoGold)} Gold`;
        toast(`ออโต้ขาย ${d.item.name} +${fmtNum(d.autoGold)}G`);
      } else {
        $("equipBanner").textContent = `✦ ได้รับ [${d.item.rarity}] ${d.item.name} (${d.item.slot}) ATK +${d.item.stats.atk} · DEF +${d.item.stats.def} · HP +${d.item.stats.hp}`;
        toast(`สุ่มได้ ${d.item.name}!`);
      }
    } else {
      const rc = d.rarityCounts || {};
      const sellTxt = d.autoSoldCount > 0 ? ` · ออโต้ขาย ${d.autoSoldCount} ชิ้น (+${fmtNum(d.autoSoldGold)}G)` : "";
      $("equipBanner").textContent = `✦ สุ่มอุปกรณ์ ${count}x: UR ${rc.UR || 0} · SSR ${rc.SSR || 0} · SR ${rc.SR || 0} · R ${rc.R || 0}${sellTxt}`;
      toast(`สุ่มอุปกรณ์ ${count} ครั้งสำเร็จ!`);
    }
    return d;
  } catch (e) {
    toast(e.message);
    return null;
  }
}

async function summonHeroBatch(count = 1) {
  try {
    const d = await api("/api/summon", {
      method: "POST",
      body: JSON.stringify({ count })
    });
    save = d.save;
    if (d.hero && !d.autoSold) selectedHunterId = d.hero.id;
    render();
    if (count === 1) {
      const sk = d.hero.skills ? d.hero.skills.map((x) => x.name).join(", ") : "";
      if (d.autoSold) {
        $("summonResult").textContent = `♻ ออโต้ขาย [${d.hero.rarity}] ${d.hero.name} รับ +${fmtNum(d.autoGold)} Gold`;
        toast(`ออโต้ขาย ${d.hero.name} +${fmtNum(d.autoGold)}G`);
      } else {
        $("summonResult").textContent = `✦ [${d.hero.rarity}] ${d.hero.name} (${d.hero.role}) | สกิล: ${sk}`;
        toast(d.hero.rarity === "SECRET" ? `★ ได้ตัวละครลับ ${d.hero.name}!` : "อัญเชิญสำเร็จ");
      }
    } else {
      const rc = d.rarityCounts || {};
      const sellTxt = d.autoSoldCount > 0 ? ` · ออโต้ขาย ${d.autoSoldCount} ตัว (+${fmtNum(d.autoSoldGold)}G)` : "";
      $("summonResult").textContent = `✦ สุ่มตัวละคร ${count}x: UR ${rc.UR || 0} · SSR ${rc.SSR || 0} · SR ${rc.SR || 0} · R ${rc.R || 0}${sellTxt}`;
      toast(`สุ่มตัวละคร ${count} ครั้งสำเร็จ!`);
    }
    return d;
  } catch (e) {
    toast(e.message);
    return null;
  }
}

async function rollPlayerSkillBatch(count = 1) {
  try {
    const d = await api("/api/player/skill/roll", {
      method: "POST",
      body: JSON.stringify({ count })
    });
    save = d.save;
    render();
    const last = d.results?.[d.results.length - 1];
    const sellTxt = d.autoSoldCount > 0 ? ` · ออโต้ขาย ${d.autoSoldCount} สกิล (+${fmtNum(d.autoSoldGold)}G)` : "";
    $("skillBanner").textContent = last
      ? `✦ สุ่มสกิล ${count}x: ล่าสุด [${last.rarity}] ${last.name}${sellTxt}`
      : `สุ่มสกิล ${count}x สำเร็จ`;
    return d;
  } catch (e) {
    toast(e.message);
    return null;
  }
}

function stopAuto() {
  autoMode = null;
  clearTimeout(autoTimer);
  syncAutoButtonsLabel();
}

function startGachaAuto(mode) {
  if (autoMode === mode) {
    stopAuto();
    return toast("หยุดออโต้สุ่มแล้ว");
  }
  stopAuto();
  autoMode = mode;
  syncAutoButtonsLabel();
  toast("เริ่มออโต้สุ่มต่อเนื่อง");

  const tick = async () => {
    if (autoMode !== mode) return;
    if (mode === "SUMMON_HERO") {
      const d = await summonHeroBatch(1);
      if (!d) return stopAuto();
      if (!d.autoSold && ["SSR", "UR", "SECRET"].includes(d.hero.rarity)) {
        stopAuto();
        return toast(`หยุดออโต้สุ่ม: ได้ [${d.hero.rarity}] ${d.hero.name}!`);
      }
    } else if (mode === "SUMMON_SKILL") {
      const d = await rollPlayerSkillBatch(1);
      if (!d) return stopAuto();
      const last = d.results?.[d.results.length - 1];
      if (last && !last.autoSold && ["SSR", "UR"].includes(last.rarity)) {
        stopAuto();
        return toast(`หยุดออโต้สุ่มสกิล: ได้ [${last.rarity}] ${last.name}!`);
      }
    } else {
      const payWith = mode === "SUMMON_EQUIP_GOLD" ? "gold" : "gems";
      const d = await rollGearBatch(payWith, 1);
      if (!d) return stopAuto();
      if (!d.autoSold && ["SSR", "UR"].includes(d.item.rarity)) {
        stopAuto();
        return toast(`หยุดออโต้สุ่มอุปกรณ์: ได้ [${d.item.rarity}] ${d.item.name}!`);
      }
    }
    autoTimer = setTimeout(tick, 320);
  };
  tick();
}

$("autoSummonBtn").onclick = () => startGachaAuto("SUMMON_HERO");
$("autoEquipGemBtn").onclick = () => startGachaAuto("SUMMON_EQUIP_GEMS");
$("autoEquipGoldBtn").onclick = () => startGachaAuto("SUMMON_EQUIP_GOLD");
$("autoSkillBtn").onclick = () => startGachaAuto("SUMMON_SKILL");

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
    toast(`รับรางวัล${d.claimed.label}: +${fmtNum(d.claimed.gold)}G · +${fmtNum(d.claimed.gems)} Gems`);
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
          <div style="font-size:12px;color:#38bdf8;margin-bottom:6px;">ทีมของคุณ ${data.battle.allowPermadeath ? "(ลูกทีมตายถาวร · ตัวเราอมตะ)" : "(ไม่ตายถาวร)"}</div>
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

async function runGateOnce(animate = true, repeatMode = false) {
  const curIdx = Number(save?.gateIndex || 0);
  const d = await api("/api/dungeon/clear", {
    method: "POST",
    body: JSON.stringify({ gateIndex: curIdx, repeatMode })
  });
  const commit = () => {
    save = d.save;
    if (!save.hunters.some((x) => x.id === selectedHunterId)) {
      selectedHunterId = PLAYER_UNIT_ID;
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
      selectedHunterId = PLAYER_UNIT_ID;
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
        toast(d.battle.deadHunterNames?.length ? "หยุดออโต้: มีลูกทีมตายถาวร!" : "หยุดออโต้: แพ้ในด่าน");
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

$("clearTowerBtn").onclick = async () => {
  try {
    const d = await api("/api/tower/clear", { method: "POST", body: "{}" });
    playBattleModal(d, () => {
      save = d.save;
      render();
      toast(d.win ? `ผ่าน ${d.tower.title} สำเร็จ!` : `ไม่ผ่าน ${d.tower.title}`);
    });
  } catch (e) {
    toast(e.message);
  }
};

$("dailyDungeonBtn").onclick = async () => {
  try {
    const d = await api("/api/daily-dungeon/run", { method: "POST", body: "{}" });
    playBattleModal(d, () => {
      save = d.save;
      if (!save.hunters.some((x) => x.id === selectedHunterId)) {
        selectedHunterId = PLAYER_UNIT_ID;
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

// ==========================================
// อัปเดตหน้าต่าง AFK Reward อัตโนมัติ
// ==========================================
setInterval(() => {
  if (typeof GameFeatures !== "undefined" && save) {
    const afk = GameFeatures.getAfkStatus();
    const el = document.getElementById("afk-status-text");
    if (el) {
      el.textContent = `สะสมแล้ว ${afk.minutes} นาที: +${fmtNum(afk.gold)} Gold | +${fmtNum(afk.exp)} EXP`;
    }
  }
}, 5000);


function getSynergySummaryText(squadList = []) {
  if (typeof GameBalance === "undefined" || !GameBalance.calculateSynergy) return "";
  const syn = GameBalance.calculateSynergy(squadList);
  const parts = [];
  if (syn.bonusPercent > 0) parts.push(`Synergy +${syn.bonusPercent}%`);
  if (Array.isArray(syn.activeBuffs) && syn.activeBuffs.length) {
    parts.push(syn.activeBuffs.join(" · "));
  }
  return parts.join(" | ");
}


if ($("claimAfkBtn")) {
  $("claimAfkBtn").onclick = () => {
    if (typeof GameFeatures !== "undefined" && save) {
      GameFeatures.claimAfkRewards(save);
      render();
    }
  };
}
