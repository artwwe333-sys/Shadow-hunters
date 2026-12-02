const $ = (id) => document.getElementById(id);

let socket = null;
let save = null;
let catalog = null;
let secretClasses = {};
let activeTab = "dungeon";
let battleState = null;
let stepTimer = null;
let isPlaying = false;
let playbackSpeed = 1;
let lastBattlePayload = null;
let autoTowerActive = false;
let autoTowerTimer = null;

function esc(s) {
  return String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function fmtNum(n) {
  return Number(n || 0).toLocaleString("en-US");
}

function toast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove("show"), 2800);
}

async function api(url, opts = {}) {
  const res = await fetch(url, {
    headers: { "Content-Type": "application/json" },
    ...opts
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "เกิดข้อผิดพลาด");
  return data;
}

const THEME_LABELS = {
  jinwoo: "SHADOW MONARCH",
  igris: "CRIMSON KNIGHT",
  cha: "SWORD DANCER",
  beru: "ANT KING",
  dragon: "DRAGON SOVEREIGN",
  healer: "DIVINE HEALER",
  healer_ur: "SERAPHIC SAINT",
  shadow: "SHADOW LEGION",
  brute: "IRON COLOSSUS",
  hunter_e: "AWAKENED HUNTER",
  goblin: "DUNGEON BEAST",
  bear: "STONE GUARDIAN"
};

const SLOT_TH = {
  weapon: "อาวุธ",
  armor: "เกราะ",
  accessory: "เครื่องประดับ"
};

function portraitHtml(theme, name, sizeClass = "") {
  const t = THEME_LABELS[theme] ? theme : "hunter_e";
  const label = THEME_LABELS[t] || "HUNTER";
  return `
    <div class="portrait-box theme-${esc(t)} ${sizeClass}">
      <div class="portrait-aura"></div>
      <div class="portrait-blade"></div>
      <div class="portrait-visor"></div>
      <span class="portrait-tag">${esc(label)}</span>
      <span class="portrait-name-mini">${esc(name || "")}</span>
    </div>
  `;
}

async function initAuth() {
  try {
    const me = await api("/api/me");
    if (me.user) {
      await enterGame(me.user);
      return;
    }
  } catch {}
  showAuth();
}

function showAuth() {
  $("authScreen").style.display = "grid";
  $("appShell").style.display = "none";
}

function showApp() {
  $("authScreen").style.display = "none";
  $("appShell").style.display = "grid";
}

let authMode = "login";
function setAuthMode(mode) {
  authMode = mode;
  $("tabLogin").classList.toggle("active", mode === "login");
  $("tabRegister").classList.toggle("active", mode === "register");
  $("authSubmitBtn").textContent = mode === "login" ? "ENTER THE SYSTEM" : "AWAKEN ACCOUNT";
  const classWrap = $("registerClassWrap");
  if (classWrap) classWrap.style.display = mode === "register" ? "block" : "none";
  $("authError").textContent = "";
}

$("tabLogin").onclick = () => setAuthMode("login");
$("tabRegister").onclick = () => setAuthMode("register");

$("authForm").onsubmit = async (e) => {
  e.preventDefault();
  $("authError").textContent = "";
  const username = $("authUsername").value.trim();
  const password = $("authPassword").value;
  const playerClass = $("authClassSelect")?.value || "";
  try {
    const endpoint = authMode === "login" ? "/api/login" : "/api/register";
    const body =
      authMode === "register"
        ? JSON.stringify({ username, password, playerClass })
        : JSON.stringify({ username, password });
    const d = await api(endpoint, { method: "POST", body });
    await enterGame(d.user);
  } catch (err) {
    $("authError").textContent = err.message;
  }
};

async function enterGame(user) {
  showApp();
  $("playerName").textContent = user.username;
  const d = await api("/api/save");
  save = d.save;
  catalog = d;
  secretClasses = d.secretClasses || {};
  if ($("autoSellSelect")) $("autoSellSelect").value = save.autoSellMode || "NONE";
  if ($("autoSellEquipSelect")) $("autoSellEquipSelect").value = save.autoSellEquipMode || "NONE";
  if ($("autoSellSkillSelect")) $("autoSellSkillSelect").value = save.autoSellSkillMode || "NONE";
  connectSocket();
  render();
}

function connectSocket() {
  if (socket) socket.disconnect();
  socket = io();
  socket.on("online", (list) => {
    $("onlineList").innerHTML = list
      .map((u) => `<span class="online-pill">● ${esc(u)}</span>`)
      .join("");
  });
  socket.on("system", (m) => appendChat(null, m.text, true));
  socket.on("chat", (m) => appendChat(m.username, m.text, false));
}

function appendChat(user, text, isSys) {
  const box = $("chatBox");
  const div = document.createElement("div");
  div.className = "chat-msg" + (isSys ? " sys" : "");
  div.innerHTML = isSys
    ? `<em>${esc(text)}</em>`
    : `<b>${esc(user)}:</b> ${esc(text)}`;
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
}

$("chatForm").onsubmit = (e) => {
  e.preventDefault();
  const inp = $("chatInput");
  const val = inp.value.trim();
  if (!val || !socket) return;
  socket.emit("chat", val);
  inp.value = "";
};

$("logoutBtn").onclick = async () => {
  stopAutoTower();
  await api("/api/logout", { method: "POST" });
  if (socket) socket.disconnect();
  save = null;
  catalog = null;
  showAuth();
};

document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.onclick = () => {
    document.querySelectorAll(".nav-btn").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    activeTab = btn.dataset.tab;
    document.querySelectorAll(".tab-panel").forEach((p) => {
      p.classList.toggle("active", p.id === "tab-" + activeTab);
    });
    if (activeTab === "guild") loadGuilds();
    if (activeTab === "player") renderPlayerAndVault();
  };
});

function render() {
  if (!save) return;
  const secObj = secretClasses[save.playerClass];
  const classBadge = save.secretClassUnlocked && secObj
    ? `${save.playerClass} · ${secObj.name}`
    : `${save.playerClass || "นักรบ"} ขั้น ${save.playerClassTier || 1}`;

  $("rankBadge").textContent = `RANK ${save.rank || "E"}`;
  $("statLv").textContent = save.level || 1;
  $("statClass").textContent = classBadge;
  $("statGold").textContent = fmtNum(save.gold);
  $("statGems").textContent = fmtNum(save.gems);
  $("statPower").textContent = fmtNum(save.teamPower || 0);
  $("statDead").textContent = save.deadCount || 0;
  $("statTower").textContent = `ชั้น ${save.towerFloor || 1}`;
  $("statPity").textContent = `SSR:${save.ssrPity || 0}/50 · UR:${save.urPity || 0}/100`;

  const reqExp = (save.level || 1) * 100;
  const pct = Math.min(100, Math.round(((save.exp || 0) / reqExp) * 100));
  $("expFill").style.width = pct + "%";
  $("expText").textContent = `${save.exp || 0} / ${reqExp} EXP (${pct}%)`;

  if ($("autoSellSelect")) $("autoSellSelect").value = save.autoSellMode || "NONE";
  if ($("autoSellEquipSelect")) $("autoSellEquipSelect").value = save.autoSellEquipMode || "NONE";
  if ($("autoSellSkillSelect")) $("autoSellSkillSelect").value = save.autoSellSkillMode || "NONE";

  renderDungeon();
  renderStory();
  renderTower();
  renderSquadAndBag();
  renderSummon();
  renderPlayerAndVault();
  renderMissions();
  renderShop();
  renderLoginReward();
  renderGuild();
}

function renderDungeon() {
  const gates = catalog?.gates || [];
  const curGate = gates[save.gateIndex] || gates[0] || {
    rank: "E",
    title: "E-Rank Gate #1",
    subtitle: "ถ้ำอสูรเริ่มต้น",
    danger: "NORMAL-HARD",
    recPower: 170,
    goldBase: 140,
    expBase: 35,
    gemBase: 6
  };

  if ($("gateRankSelect")) {
    $("gateRankSelect").innerHTML = gates
      .map(
        (g, idx) =>
          `<option value="${idx}" ${idx === save.gateIndex ? "selected" : ""}>${esc(
            g.title
          )} (Rec PWR ${fmtNum(g.recPower)})</option>`
      )
      .join("");
  }

  $("gateTitle").textContent = curGate.title;
  $("gateSubtitle").textContent = curGate.subtitle;
  $("gateDanger").textContent = curGate.danger;
  $("gateRecPower").textContent = fmtNum(curGate.recPower);
  $("gateRewards").textContent = `+${curGate.goldBase}G · +${curGate.expBase} EXP · +${curGate.gemBase} Gems · +1 เศษเงา`;

  const dailyLeft = save.dailyDungeonRunsLeft ?? 3;
  $("dailyRunsLeft").textContent = `${dailyLeft} ครั้ง`;
  $("dailyRunBtn").disabled = dailyLeft <= 0;
}

if ($("gateRankSelect")) {
  $("gateRankSelect").onchange = async (e) => {
    try {
      const d = await api("/api/gate/select", {
        method: "POST",
        body: JSON.stringify({ gateIndex: Number(e.target.value) })
      });
      save = d.save;
      render();
    } catch (err) {
      toast(err.message);
    }
  };
}

function renderStory() {
  const chapters = catalog?.storyChapters || [];
  const st = chapters[save.storyIndex] || chapters[0] || {
    chapter: "บทที่ 1",
    title: "วิหารคู่ขนานคาร์เทนอน",
    subtitle: "เริ่มต้นเรื่องราว",
    danger: "STORY · PERMADEATH",
    recPower: 220,
    goldBase: 220,
    expBase: 55,
    gemBase: 12
  };

  if ($("storySelect")) {
    $("storySelect").innerHTML = chapters
      .map(
        (c, idx) =>
          `<option value="${idx}" ${idx === save.storyIndex ? "selected" : ""}>${esc(
            c.chapter
          )}: ${esc(c.title)} (Rec PWR ${fmtNum(c.recPower)})</option>`
      )
      .join("");
  }

  if ($("storyTitle")) $("storyTitle").textContent = `${st.chapter}: ${st.title}`;
  if ($("storySubtitle")) $("storySubtitle").textContent = st.subtitle;
  if ($("storyRecPower")) $("storyRecPower").textContent = fmtNum(st.recPower);
  if ($("storyRewards")) {
    $("storyRewards").textContent = `+${st.goldBase}G · +${st.expBase} EXP · +${st.gemBase} Gems · +1 โพชั่น EXP เล็ก`;
  }
}

if ($("storySelect")) {
  $("storySelect").onchange = async (e) => {
    try {
      const d = await api("/api/story/select", {
        method: "POST",
        body: JSON.stringify({ storyIndex: Number(e.target.value) })
      });
      save = d.save;
      render();
    } catch (err) {
      toast(err.message);
    }
  };
}

function renderTower() {
  const floor = Math.max(1, Math.min(100, Number(save.towerFloor) || 1));
  const mult = Number((1.15 + (floor - 1) * 0.14).toFixed(2));
  const isBoss = floor % 5 === 0;
  const recPwr = Math.round(210 * mult);
  const goldEst = 160 + floor * 38;
  const gemEst = isBoss ? 25 + Math.floor(floor / 5) * 3 : 6 + Math.floor(floor / 10);

  if ($("towerFloorLabel")) $("towerFloorLabel").textContent = `ชั้นที่ ${floor} / 100${isBoss ? " · BOSS" : ""}`;
  if ($("towerMultText")) $("towerMultText").textContent = `${mult}x`;
  if ($("towerRecPower")) $("towerRecPower").textContent = fmtNum(recPwr);
  if ($("towerRewardsText")) {
    $("towerRewardsText").textContent = `+${fmtNum(goldEst)}G · +${gemEst} Gems · +1 เศษเงา${isBoss ? " · +1 แกนผลึก +1 โพชั่นใหญ่" : ""}`;
  }
}

function stopAutoTower() {
  autoTowerActive = false;
  clearTimeout(autoTowerTimer);
  if ($("autoTowerBtn")) $("autoTowerBtn").textContent = "AUTO TOWER";
}

async function runTowerStep() {
  const d = await api("/api/tower/clear", { method: "POST", body: "{}" });
  save = d.save;
  render();
  startBattlePlayback(d.battle, d.reward, d.win);
  return d;
}

if ($("towerFightBtn")) {
  $("towerFightBtn").onclick = async () => {
    stopAutoTower();
    try {
      await runTowerStep();
    } catch (e) {
      toast(e.message);
    }
  };
}

if ($("autoTowerBtn")) {
  $("autoTowerBtn").onclick = async () => {
    if (autoTowerActive) {
      stopAutoTower();
      toast("หยุด AUTO TOWER แล้ว");
      return;
    }
    autoTowerActive = true;
    $("autoTowerBtn").textContent = "STOP AUTO TOWER";
    toast("เริ่ม AUTO TOWER");
    const loop = async () => {
      if (!autoTowerActive) return;
      try {
        const res = await runTowerStep();
        if (!res.win || (save.towerFloor || 1) >= 100) {
          stopAutoTower();
          return;
        }
        autoTowerTimer = setTimeout(loop, 1400);
      } catch (e) {
        stopAutoTower();
        toast(e.message);
      }
    };
    loop();
  };
}

function renderSquadAndBag() {
  const hunters = save.hunters || [];
  const teamSet = new Set(save.team || []);
  const pStats = save.playerStats || { hp: 230, atk: 46, def: 28, spd: 15 };
  const pPower = save.playerPower || 0;
  const pEq = save.playerEquipped || { weapon: null, armor: null, accessory: null };
  const eqById = Object.fromEntries((save.inventory || []).map((eq) => [eq.id, eq]));
  const secObj = secretClasses[save.playerClass];
  const playerDisplayName = save.secretClassUnlocked && secObj
    ? `ตัวเรา · ${secObj.name}`
    : `ตัวเรา [${save.playerClass || "นักรบ"} ขั้น ${save.playerClassTier || 1}]`;

  const pEqSummary = ["weapon", "armor", "accessory"]
    .map((sl) => `${SLOT_TH[sl]}: ${pEq[sl] && eqById[pEq[sl]] ? `${eqById[pEq[sl]].name} +${eqById[pEq[sl]].enhance || 0}` : "ว่าง"}`)
    .join(" · ");

  const equippedSkills = (save.playerEquippedSkills || [])
    .map((sid) => (save.skillInventory || []).find((sk) => sk.id === sid))
    .filter(Boolean);

  const playerCardHtml = `
    <div class="hunter-card in-team player-fixed-card">
      <div class="hunter-top">
        ${portraitHtml(secObj?.theme || "jinwoo", playerDisplayName, "portrait-sm")}
        <div class="hunter-meta">
          <div class="hunter-name">${esc(playerDisplayName)}</div>
          <div class="hunter-sub">Lv.${save.level || 1} · ห้ามนำออกทีม · ไม่ตายถาวร</div>
          <div class="hunter-pwr">PWR ${fmtNum(pPower)}</div>
        </div>
      </div>
      <div class="hunter-stats">HP ${pStats.hp} · ATK ${pStats.atk} · DEF ${pStats.def} · SPD ${pStats.spd}</div>
      <div class="hunter-sub">สกิล (${equippedSkills.length}/3): ${equippedSkills.length ? equippedSkills.map((x) => `${x.name} [${x.rarity}]`).join(", ") : "ยังไม่ได้ใส่สกิล"}</div>
      <div class="hunter-sub">อุปกรณ์: ${esc(pEqSummary)}</div>
      <div class="hunter-actions">
        <span class="squad-tag">LEADER LOCKED</span>
        <button type="button" class="btn btn-ghost" onclick="autoEquipTarget('player', null)">AUTO EQUIP</button>
      </div>
    </div>
  `;

  const squadCardsHtml = hunters
    .map((h) => {
      const inTeam = teamSet.has(h.id);
      const st = h.stats || { hp: 120, atk: 25, def: 15, spd: 12 };
      const lvScale = 1 + ((h.level || 1) - 1) * 0.17;
      const starScale = 1 + (h.stars || 0) * 0.12;
      const scale = lvScale * starScale;
      const effHp = Math.round(st.hp * scale);
      const effAtk = Math.round(st.atk * scale);
      const effDef = Math.round(st.def * scale);
      const nextLvGold = (h.level || 1) * 85;
      const sellGold = catalog?.sellGoldMap?.[h.rarity] || 85;
      const hasDupe = hunters.some((x) => x.id !== h.id && x.charId === h.charId);
      const stars = Number(h.stars || 0);
      const starText = "★".repeat(stars) + "☆".repeat(Math.max(0, 5 - stars));
      const eq = h.equipped || { weapon: null, armor: null, accessory: null };
      const eqSummary = ["weapon", "armor", "accessory"]
        .map((sl) => `${SLOT_TH[sl]}: ${eq[sl] && eqById[eq[sl]] ? `${eqById[eq[sl]].name} +${eqById[eq[sl]].enhance || 0}` : "-"}`)
        .join(" | ");

      return `
        <div class="hunter-card ${inTeam ? "in-team" : ""}">
          <div class="hunter-top">
            ${portraitHtml(h.theme, h.name, "portrait-sm")}
            <div class="hunter-meta">
              <div class="hunter-name">${esc(h.name)}</div>
              <div class="hunter-sub">[${esc(h.rarity)}] · ${esc(h.role)} · Lv.${h.level || 1} · <span class="star-badge">${starText}</span></div>
              <div class="hunter-pwr">PWR ${fmtNum(h.power || 0)}</div>
            </div>
          </div>
          <div class="hunter-stats">HP ${effHp} · ATK ${effAtk} · DEF ${effDef} · SPD ${st.spd || 12}</div>
          <div class="hunter-sub">อุปกรณ์: ${esc(eqSummary)}</div>
          <div class="hunter-actions">
            <button type="button" class="btn ${inTeam ? "btn-ghost" : "btn-cyan"}" onclick="toggleTeam('${esc(h.id)}')">
              ${inTeam ? "ถอดจากทีม" : "จัดลงทีม"}
            </button>
            <button type="button" class="btn btn-gold" onclick="levelUpHunter('${esc(h.id)}')">
              อัพเลเวล (${fmtNum(nextLvGold)}G)
            </button>
            <button type="button" class="btn btn-cyan" ${stars >= 5 || !hasDupe ? "disabled" : ""} onclick="starUpHunter('${esc(h.id)}')">
              ${stars >= 5 ? "MAX 5★" : `อัพดาว (${hasDupe ? "พร้อม" : "ขาดตัวซ้ำ"})`}
            </button>
            <button type="button" class="btn btn-ghost" onclick="autoEquipTarget('hunter', '${esc(h.id)}')">
              AUTO EQUIP
            </button>
            <button type="button" class="btn btn-danger" onclick="sellHunter('${esc(h.id)}')">
              ขาย (+${sellGold}G)
            </button>
          </div>
        </div>
      `;
    })
    .join("");

  $("hunterGrid").innerHTML = playerCardHtml + squadCardsHtml;
  renderBagSections();
}

function renderBagSections() {
  const inv = save.inventory || [];
  const pEq = save.playerEquipped || { weapon: null, armor: null, accessory: null };
  const hunters = save.hunters || [];
  const activeTargetType = $("equipTargetTypeSelect")?.value || "player";
  const activeHunterId = $("equipTargetHunterSelect")?.value || (hunters[0]?.id || "");

  if ($("equipTargetHunterSelect")) {
    $("equipTargetHunterSelect").style.display = activeTargetType === "hunter" ? "inline-block" : "none";
    $("equipTargetHunterSelect").innerHTML = hunters
      .map((h) => `<option value="${esc(h.id)}" ${h.id === activeHunterId ? "selected" : ""}>${esc(h.name)} (Lv.${h.level})</option>`)
      .join("");
  }

  if ($("bagEquipGrid")) {
    if (!inv.length) {
      $("bagEquipGrid").innerHTML = `<div class="card-sub">ไม่มีอุปกรณ์ในกระเป๋า</div>`;
    } else {
      $("bagEquipGrid").innerHTML = inv
        .map((eq) => {
          const enh = Number(eq.enhance || 0);
          const mult = 1 + enh * 0.14;
          const scHp = Math.round((eq.stats?.hp || 0) * mult);
          const scAtk = Math.round((eq.stats?.atk || 0) * mult);
          const scDef = Math.round((eq.stats?.def || 0) * mult);
          const nextCostG = (enh + 1) * 140;
          const nextShard = Math.max(1, Math.floor((enh + 2) / 2));
          const ratePct = enh < 5 ? 100 : Math.max(40, 85 - (enh - 5) * 5);
          const riskTag = enh >= 5 ? "เสี่ยงแตก" : "ไม่แตก";
          const sellG = (catalog?.equipSellGoldMap?.[eq.rarity] || 75) + enh * 50;

          let holderLabel = "ว่าง";
          if (Object.values(pEq).includes(eq.id)) {
            holderLabel = "สวมใส่โดย: ตัวเรา";
          } else {
            const owner = hunters.find(
              (h) => h.equipped?.weapon === eq.id || h.equipped?.armor === eq.id || h.equipped?.accessory === eq.id
            );
            if (owner) holderLabel = `สวมใส่โดย: ${owner.name}`;
          }

          const isEquippedOnSelected =
            activeTargetType === "player"
              ? pEq[eq.slot] === eq.id
              : (hunters.find((h) => h.id === activeHunterId)?.equipped?.[eq.slot] === eq.id);

          return `
            <div class="hunter-card">
              <div class="hunter-name">${esc(eq.name)} ${enh > 0 ? `<span class="star-badge">+${enh}</span>` : ""}</div>
              <div class="hunter-sub">[${esc(eq.rarity)}] · ช่อง${esc(SLOT_TH[eq.slot] || eq.slot)} · ${esc(holderLabel)}</div>
              <div class="hunter-stats">HP +${scHp} · ATK +${scAtk} · DEF +${scDef}</div>
              <div class="hunter-actions">
                <button type="button" class="btn ${isEquippedOnSelected ? "btn-ghost" : "btn-cyan"}" onclick="toggleEquip('${esc(eq.id)}')">
                  ${isEquippedOnSelected ? "ถอดออก" : "สวมใส่"}
                </button>
                ${
                  enh < 15
                    ? `<button type="button" class="btn btn-gold" onclick="enhanceEquipment('${esc(eq.id)}', event)">
                        ตีบวก +${enh + 1} (${ratePct}%·${riskTag}·${fmtNum(nextCostG)}G/${nextShard}เศษ)
                      </button>`
                    : `<span class="squad-tag">MAX +15</span>`
                }
                <button type="button" class="btn btn-danger" onclick="sellEquipment('${esc(eq.id)}')">
                  ขาย (+${fmtNum(sellG)}G)
                </button>
              </div>
            </div>
          `;
        })
        .join("");
    }
  }

  if ($("bagPotionGrid")) {
    const pCatalog = catalog?.potionCatalog || [];
    $("bagPotionGrid").innerHTML = pCatalog
      .map((pot) => {
        const cnt = Number(save.potions?.[pot.itemId] || 0);
        const options = hunters
          .map((h) => `<option value="${esc(h.id)}">${esc(h.name)} (Lv.${h.level})</option>`)
          .join("");
        return `
          <div class="hunter-card">
            <div class="hunter-name">${esc(pot.name)} (x${cnt})</div>
            <div class="hunter-sub">${esc(pot.desc)}</div>
            <div class="hunter-actions">
              <select id="potTarget_${esc(pot.itemId)}" class="select-dark">${options}</select>
              <button type="button" class="btn btn-gold" ${cnt <= 0 || !hunters.length ? "disabled" : ""} onclick="usePotion('${esc(pot.itemId)}')">
                ใช้โพชั่น
              </button>
            </div>
          </div>
        `;
      })
      .join("");
  }

  if ($("bagMaterialGrid")) {
    const mCatalog = catalog?.materialCatalog || [];
    $("bagMaterialGrid").innerHTML = mCatalog
      .map((mat) => {
        const cnt = Number(save.materials?.[mat.itemId] || 0);
        return `
          <div class="hunter-card">
            <div class="hunter-name">${esc(mat.name)} (x${cnt})</div>
            <div class="hunter-sub">${esc(mat.desc)}</div>
            <div class="hunter-actions">
              <button type="button" class="btn btn-ghost" ${cnt <= 0 ? "disabled" : ""} onclick="salvageMaterial('${esc(mat.itemId)}')">
                แปรรูปเป็น +${mat.goldValue}G
              </button>
            </div>
          </div>
        `;
      })
      .join("");
  }
}

async function toggleEquip(equipId) {
  const targetType = $("equipTargetTypeSelect")?.value || "player";
  const hunterId = $("equipTargetHunterSelect")?.value || "";
  try {
    const d = await api("/api/equip/toggle", {
      method: "POST",
      body: JSON.stringify({ equipId, targetType, hunterId })
    });
    save = d.save;
    render();
    toast(`อัปเดตอุปกรณ์ของ ${d.targetName} แล้ว`);
  } catch (e) {
    toast(e.message);
  }
}

async function autoEquipTarget(targetType, hunterId) {
  try {
    const d = await api("/api/equip/auto", {
      method: "POST",
      body: JSON.stringify({ targetType, hunterId })
    });
    save = d.save;
    render();
    toast(`สวมใส่อุปกรณ์อัตโนมัติให้ ${d.targetName} แล้ว`);
  } catch (e) {
    toast(e.message);
  }
}

if ($("autoEquipBtn")) {
  $("autoEquipBtn").onclick = () => {
    const targetType = $("equipTargetTypeSelect")?.value || "player";
    const hunterId = $("equipTargetHunterSelect")?.value || "";
    autoEquipTarget(targetType, hunterId);
  };
}

if ($("equipTargetTypeSelect")) {
  $("equipTargetTypeSelect").onchange = () => renderBagSections();
}
if ($("equipTargetHunterSelect")) {
  $("equipTargetHunterSelect").onchange = () => renderBagSections();
}

async function enhanceEquipment(equipId, ev) {
  if (ev) ev.stopPropagation();
  const useProtection = Boolean($("useEnhanceProtCheckbox")?.checked);
  try {
    const d = await api("/api/equip/enhance", {
      method: "POST",
      body: JSON.stringify({ equipId, useProtection })
    });
    save = d.save;
    render();
    if (d.outcome === "SUCCESS") {
      toast(`ตีบวก ${d.equip.name} เป็น +${d.equip.enhance} สำเร็จ! (${d.successRate}%)`);
    } else if (d.outcome === "DOWNGRADED") {
      toast(`ตีบวกพลาด (${d.successRate}%) — กันแตกทำงาน! ลดเป็น +${d.equip.enhance}`);
    } else {
      toast(`ตีบวกพลาด (${d.successRate}%) — อุปกรณ์ ${d.equip.name} แตกและหายไปแล้ว!`);
    }
  } catch (e) {
    toast(e.message);
  }
}

async function fuseEquip(rarity) {
  try {
    const d = await api("/api/equip/fuse", {
      method: "POST",
      body: JSON.stringify({ rarity })
    });
    save = d.save;
    render();
    toast(`หลอมสำเร็จ! ได้รับ [${d.created.rarity}] ${d.created.name}`);
  } catch (e) {
    toast(e.message);
  }
}

async function sellEquipment(equipId) {
  try {
    const d = await api("/api/equip/sell", {
      method: "POST",
      body: JSON.stringify({ equipId })
    });
    save = d.save;
    render();
    toast(`ขาย ${d.soldEquip.name} ได้รับ +${fmtNum(d.goldGain)} Gold`);
  } catch (e) {
    toast(e.message);
  }
}

async function usePotion(potionId) {
  const hunterId = $(`potTarget_${potionId}`)?.value || "";
  try {
    const d = await api("/api/bag/potion/use", {
      method: "POST",
      body: JSON.stringify({ potionId, hunterId })
    });
    save = d.save;
    render();
    toast(`ใช้ ${d.potion.name} ให้ ${d.hunter.name} เป็น Lv.${d.hunter.level}`);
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

async function toggleTeam(id) {
  const cur = new Set(save.team || []);
  if (cur.has(id)) {
    cur.delete(id);
  } else {
    if (cur.size >= 4) return toast("ลูกทีมจัดได้สูงสุด 4 คน (+ ตัวเรา 1 คน = 5)");
    cur.add(id);
  }
  try {
    const d = await api("/api/team", {
      method: "POST",
      body: JSON.stringify({ teamIds: [...cur] })
    });
    save = d.save;
    render();
  } catch (e) {
    toast(e.message);
  }
}

$("autoTeamBtn").onclick = async () => {
  try {
    const d = await api("/api/team/auto", { method: "POST", body: "{}" });
    save = d.save;
    render();
    toast("จัดลูกทีมอัตโนมัติตามพลังรบสูงสุดแล้ว");
  } catch (e) {
    toast(e.message);
  }
};

async function levelUpHunter(hunterId) {
  try {
    const d = await api("/api/hunter/levelup", {
      method: "POST",
      body: JSON.stringify({ hunterId })
    });
    save = d.save;
    render();
    toast(`${d.hunter.name} อัพเป็น Lv.${d.hunter.level} แล้ว`);
  } catch (e) {
    toast(e.message);
  }
}

async function starUpHunter(hunterId) {
  try {
    const d = await api("/api/hunter/starup", {
      method: "POST",
      body: JSON.stringify({ hunterId })
    });
    save = d.save;
    render();
    toast(`${d.hunter.name} อัพเป็น ${d.hunter.stars}★ สำเร็จ! (ใช้ตัวซ้ำ 1 ตัว)`);
  } catch (e) {
    toast(e.message);
  }
}

async function sellHunter(hunterId) {
  try {
    const d = await api("/api/hunter/sell", {
      method: "POST",
      body: JSON.stringify({ hunterId })
    });
    save = d.save;
    render();
    toast(`ขาย ${d.soldHunter.name} ได้รับ +${fmtNum(d.goldGain)} Gold`);
  } catch (e) {
    toast(e.message);
  }
}

function renderSummon() {
  const rates = catalog?.heroRatesPublic || [];
  if ($("ratesList")) {
    $("ratesList").innerHTML = rates
      .map((r) => `<span class="rate-chip">[${esc(r.rarity)}] ${esc(r.rate)}</span>`)
      .join("");
  }

  const eqRates = catalog?.equipRatesPublic || [];
  if ($("equipRatesList")) {
    $("equipRatesList").innerHTML = eqRates
      .map((r) => `<span class="rate-chip">[${esc(r.rarity)}] ${esc(r.rate)}</span>`)
      .join("");
  }

  const skRates = catalog?.skillRatesPublic || [];
  if ($("skillRatesList")) {
    $("skillRatesList").innerHTML = skRates
      .map((r) => `<span class="rate-chip">[${esc(r.rarity)}] ${esc(r.rate)}</span>`)
      .join("");
  }

  renderPlayerSkillInventory();
}

function renderPlayerSkillInventory() {
  const grid = $("playerSkillGrid");
  if (!grid) return;
  const skills = save.skillInventory || [];
  const eqIds = new Set(save.playerEquippedSkills || []);

  if ($("equippedSkillCountLabel")) {
    $("equippedSkillCountLabel").textContent = `สกิลที่ใส่อยู่: ${eqIds.size} / 3 ช่อง`;
  }

  if (!skills.length) {
    grid.innerHTML = `<div class="card-sub">ยังไม่มีสกิลตัวเราในคลัง กดสุ่มสกิลด้านบนได้เลย</div>`;
    return;
  }

  grid.innerHTML = skills
    .map((sk) => {
      const equipped = eqIds.has(sk.id);
      const sellG = catalog?.skillSellGoldMap?.[sk.rarity] || 65;
      return `
        <div class="hunter-card ${equipped ? "in-team" : ""}">
          <div class="hunter-name">[${esc(sk.rarity)}] ${esc(sk.name)}</div>
          <div class="hunter-sub">${esc(sk.desc || "")}</div>
          <div class="hunter-actions">
            <button type="button" class="btn ${equipped ? "btn-ghost" : "btn-cyan"}" onclick="togglePlayerSkill('${esc(sk.id)}')">
              ${equipped ? "ถอดสกิล" : "ใส่สกิล"}
            </button>
            <button type="button" class="btn btn-danger" ${equipped ? "disabled" : ""} onclick="sellPlayerSkill('${esc(sk.id)}')">
              ขาย (+${sellG}G)
            </button>
          </div>
        </div>
      `;
    })
    .join("");
}

async function togglePlayerSkill(skillId) {
  try {
    const d = await api("/api/skill/toggle", {
      method: "POST",
      body: JSON.stringify({ skillId })
    });
    save = d.save;
    render();
  } catch (e) {
    toast(e.message);
  }
}

async function sellPlayerSkill(skillId) {
  try {
    const d = await api("/api/skill/sell", {
      method: "POST",
      body: JSON.stringify({ skillId })
    });
    save = d.save;
    render();
    toast(`ขายสกิล ${d.soldSkill.name} รับ +${fmtNum(d.goldGain)} Gold`);
  } catch (e) {
    toast(e.message);
  }
}

if ($("autoEquipSkillBtn")) {
  $("autoEquipSkillBtn").onclick = async () => {
    try {
      const d = await api("/api/skill/auto", { method: "POST", body: "{}" });
      save = d.save;
      render();
      toast("กดใส่สกิลอัตโนมัติ (สูงสุด 3 สกิล) เรียบร้อยแล้ว");
    } catch (e) {
      toast(e.message);
    }
  };
}

if ($("autoSellSkillSelect")) {
  $("autoSellSkillSelect").onchange = async (e) => {
    try {
      const d = await api("/api/skill/autosell", {
        method: "POST",
        body: JSON.stringify({ autoSellSkillMode: e.target.value })
      });
      save = d.save;
      toast("บันทึกโหมดออโต้ขายสกิลแล้ว");
    } catch (err) {
      toast(err.message);
    }
  };
}

let autoSkillPullTimer = null;
async function runSkillSummon(count) {
  const d = await api("/api/skill/summon", {
    method: "POST",
    body: JSON.stringify({ count })
  });
  save = d.save;
  render();
  const box = $("skillSummonResult");
  if (box) {
    if (count === 1) {
      const sk = d.skill;
      box.innerHTML = `
        <div class="summon-banner">
          <div class="summon-title">[${esc(sk.rarity)}] ${esc(sk.name)}</div>
          <div class="card-sub">${esc(sk.desc)}</div>
          <div class="card-sub">${d.autoSold ? `ออโต้ขายอัตโนมัติ +${d.autoGold} Gold` : "เก็บเข้าคลังสกิลตัวเราแล้ว"}</div>
        </div>
      `;
    } else {
      const c = d.rarityCounts || {};
      box.innerHTML = `
        <div class="summon-banner">
          <div class="summon-title">สุ่มสกิล ${count} ครั้ง · R:${c.R || 0} SR:${c.SR || 0} SSR:${c.SSR || 0} UR:${c.UR || 0}</div>
          <div class="card-sub">ออโต้ขาย ${d.autoSoldCount || 0} สกิล · รับทอง +${fmtNum(d.autoSoldGold || 0)} Gold</div>
        </div>
      `;
    }
  }
}

[1, 10, 50, 100].forEach((n) => {
  const btn = $(`summonSkill${n}Btn`);
  if (btn) {
    btn.onclick = async () => {
      try {
        await runSkillSummon(n);
      } catch (e) {
        toast(e.message);
      }
    };
  }
});

if ($("autoPullSkillBtn")) {
  $("autoPullSkillBtn").onclick = () => {
    if (autoSkillPullTimer) {
      clearInterval(autoSkillPullTimer);
      autoSkillPullTimer = null;
      $("autoPullSkillBtn").textContent = "AUTO ROLL (10x)";
      toast("หยุดออโต้สุ่มสกิลแล้ว");
      return;
    }
    $("autoPullSkillBtn").textContent = "STOP AUTO ROLL";
    toast("เริ่มออโต้สุ่มสกิล 10x");
    autoSkillPullTimer = setInterval(async () => {
      try {
        await runSkillSummon(10);
      } catch (e) {
        clearInterval(autoSkillPullTimer);
        autoSkillPullTimer = null;
        $("autoPullSkillBtn").textContent = "AUTO ROLL (10x)";
        toast(e.message);
      }
    }, 900);
  };
}

$("autoSellSelect").onchange = async (e) => {
  try {
    const d = await api("/api/summon/autosell", {
      method: "POST",
      body: JSON.stringify({ autoSellMode: e.target.value })
    });
    save = d.save;
    toast("บันทึกโหมดออโต้ขายตัวละครแล้ว");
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
    toast("บันทึกโหมดออโต้ขายอุปกรณ์แล้ว");
  } catch (err) {
    toast(err.message);
  }
};

async function runSummon(count) {
  const d = await api("/api/summon", {
    method: "POST",
    body: JSON.stringify({ count })
  });
  save = d.save;
  render();

  if (count === 1) {
    const h = d.hero;
    $("summonResult").innerHTML = `
      <div class="summon-banner">
        ${portraitHtml(h.theme, h.name, "portrait-lg")}
        <div>
          <div class="summon-title">[${esc(h.rarity)}] ${esc(h.name)}</div>
          <div class="card-sub">สาย: ${esc(h.role)} · พลังรบ ${fmtNum(h.power)}</div>
          <div class="card-sub">พาสซีพ: ${esc(h.passive?.name || "-")} — ${esc(h.passive?.desc || "")}</div>
          <div class="card-sub">${
            d.autoSold
              ? `ออโต้ขายอัตโนมัติ รับ +${d.autoGold} Gold`
              : "เพิ่มเข้ากองกำลังเรียบร้อยแล้ว"
          }</div>
        </div>
      </div>
    `;
  } else {
    const c = d.rarityCounts || {};
    const topHits = (d.results || [])
      .filter((x) => !x.autoSold && (x.rarity === "SSR" || x.rarity === "UR" || x.rarity === "SECRET"))
      .slice(0, 8);

    $("summonResult").innerHTML = `
      <div class="summon-banner multi-summary">
        <div>
          <div class="summon-title">อัญเชิญสำเร็จ ${count} ครั้ง!</div>
          <div class="card-sub">
            สรุปผล: R <b>${c.R || 0}</b> · SR <b>${c.SR || 0}</b> · SSR <b>${c.SSR || 0}</b> · UR <b>${c.UR || 0}</b> · SECRET <b>${c.SECRET || 0}</b>
          </div>
          <div class="card-sub">
            ออโต้ขาย <b>${d.autoSoldCount || 0}</b> ตัว · รับทองรวม <b>+${fmtNum(d.autoSoldGold || 0)} Gold</b>
          </div>
          ${
            topHits.length
              ? `<div class="multi-hits">${topHits
                  .map((x) => `<span class="hit-pill">[${esc(x.rarity)}] ${esc(x.name)}</span>`)
                  .join("")}</div>`
              : `<div class="card-sub">เปิดครบ ${count} ครั้งแล้ว</div>`
          }
        </div>
      </div>
    `;
  }
}

[1, 10, 50, 100].forEach((n) => {
  const btn = $(`summon${n}Btn`);
  if (btn) {
    btn.onclick = async () => {
      try {
        await runSummon(n);
      } catch (e) {
        toast(e.message);
      }
    };
  }
});

async function runEquipRoll(count, payWith) {
  const d = await api("/api/equip/roll", {
    method: "POST",
    body: JSON.stringify({ count, payWith })
  });
  save = d.save;
  render();
  const unitLabel = payWith === "gold" ? "Gold" : "Gems";
  if (count === 1) {
    const it = d.item;
    $("equipResult").innerHTML = `
      <div class="summon-banner">
        <div>
          <div class="summon-title">[${esc(it.rarity)}] ${esc(it.name)} (${esc(SLOT_TH[it.slot] || it.slot)})</div>
          <div class="card-sub">HP +${it.stats.hp} · ATK +${it.stats.atk} · DEF +${it.stats.def} (จ่ายด้วย ${unitLabel})</div>
          <div class="card-sub">${d.autoSold ? `ออโต้ขายอัตโนมัติ +${d.autoGold} Gold` : "เก็บเข้ากระเป๋าแล้ว"}</div>
        </div>
      </div>
    `;
  } else {
    const c = d.rarityCounts || {};
    $("equipResult").innerHTML = `
      <div class="summon-banner">
        <div>
          <div class="summon-title">สุ่มอุปกรณ์ ${count} ครั้ง (${unitLabel}) · R:${c.R || 0} SR:${c.SR || 0} SSR:${c.SSR || 0} UR:${c.UR || 0}</div>
          <div class="card-sub">ออโต้ขาย ${d.autoSoldCount || 0} ชิ้น · รับทอง +${fmtNum(d.autoSoldGold || 0)} Gold</div>
        </div>
      </div>
    `;
  }
}

[1, 10, 50, 100].forEach((n) => {
  const gemBtn = $(`equipGem${n}Btn`);
  if (gemBtn) {
    gemBtn.onclick = async () => {
      try {
        await runEquipRoll(n, "gems");
      } catch (e) {
        toast(e.message);
      }
    };
  }
  const goldBtn = $(`equipGold${n}Btn`);
  if (goldBtn) {
    goldBtn.onclick = async () => {
      try {
        await runEquipRoll(n, "gold");
      } catch (e) {
        toast(e.message);
      }
    };
  }
});

function renderPlayerAndVault() {
  if (!save) return;
  const classList = catalog?.classList || ["นักรบ", "นักฆ่า", "แทงก์", "จอมเวท", "ฮีลเลอร์"];
  const tiers = catalog?.classTiers || [];
  const curTier = Number(save.playerClassTier || 1);
  const nextTierObj = tiers.find((t) => t.tier === curTier + 1);
  const st = save.playerStats || { hp: 230, atk: 46, def: 28, spd: 15 };
  const secObj = secretClasses[save.playerClass];

  if ($("playerClassSelect")) {
    $("playerClassSelect").innerHTML = classList
      .map((c) => `<option value="${esc(c)}" ${c === save.playerClass ? "selected" : ""}>${esc(c)}</option>`)
      .join("");
  }

  if ($("playerClassTierLabel")) {
    const secBadge = save.secretClassUnlocked && secObj ? ` · [คลาสลับ: ${secObj.name}]` : "";
    $("playerClassTierLabel").textContent = `คลาสปัจจุบัน: ${save.playerClass} · ขั้นที่ ${curTier}${secBadge} (PWR ${fmtNum(save.playerPower || 0)})`;
  }

  if ($("playerEffectiveStats")) {
    $("playerEffectiveStats").textContent = `สเตตัสตัวเรา: HP ${st.hp} · ATK ${st.atk} · DEF ${st.def} · SPD ${st.spd}`;
  }

  if ($("advanceClassReqLine")) {
    if (!nextTierObj) {
      $("advanceClassReqLine").textContent = "พัฒนาคลาสถึงขั้นสูงสุดแล้ว";
      if ($("advanceClassBtn")) $("advanceClassBtn").disabled = true;
    } else {
      $("advanceClassReqLine").textContent = `ขั้นถัดไป: ${nextTierObj.title} · ต้องใช้ Lv.${nextTierObj.reqLv}, ${fmtNum(nextTierObj.costGold)}G, เศษเงา ${nextTierObj.costShard}, แกนผลึก ${nextTierObj.costCore}`;
      if ($("advanceClassBtn")) $("advanceClassBtn").disabled = false;
    }
  }

  if ($("secretClassCondLine")) {
    if (secObj) {
      const statusTxt = save.secretClassUnlocked ? "ปลดล็อกแล้ว (1.45x)" : "ยังไม่ปลดล็อก";
      $("secretClassCondLine").textContent = `คลาสลับ (${statusTxt}): ${secObj.name} — เงื่อนไข: ${secObj.condText}`;
    } else {
      $("secretClassCondLine").textContent = "คลาสลับ: -";
    }
  }

  if ($("unlockSecretClassBtn")) {
    $("unlockSecretClassBtn").disabled = Boolean(save.secretClassUnlocked);
  }

  if ($("vaultSummaryGrid")) {
    const items = [
      ["เลเวลผู้เล่น / แรงก์", `Lv.${save.level || 1} (${save.rank || "E"})`],
      ["คลาส / ขั้นคลาส", `${save.playerClass || "นักรบ"} · ขั้น ${curTier}`],
      ["คลาสลับ", save.secretClassUnlocked && secObj ? secObj.name : "ยังไม่ปลดล็อก"],
      ["พลังรบรวมทีม", fmtNum(save.teamPower || 0)],
      ["Gold / Gems", `${fmtNum(save.gold)} G / ${fmtNum(save.gems)} Gems`],
      ["ฮันเตอร์ในคลัง", `${(save.hunters || []).length} ตัว (ตายถาวร ${save.deadCount || 0})`],
      ["สกิลตัวเราในคลัง", `${(save.skillInventory || []).length} สกิล (ใส่ ${save.playerEquippedSkills?.length || 0}/3)`],
      ["อุปกรณ์ในกระเป๋า", `${(save.inventory || []).length} ชิ้น`],
      ["โพชั่น EXP", `เล็ก ${save.potions?.potion_exp_sm || 0} · ใหญ่ ${save.potions?.potion_exp_lg || 0}`],
      ["วัตถุดิบ", `เศษเงา ${save.materials?.mat_shadow_shard || 0} · แกนผลึก ${save.materials?.mat_mana_core || 0}`],
      ["ชั้นหอคอยทดสอบ", `ชั้นที่ ${save.towerFloor || 1} / 100`],
      ["สถิติพิชิต", `เกต ${save.gatesCleared || 0} · สตอรี่ ${save.storyCleared || 0} · Arena ${save.arenaWins || 0}`]
    ];
    $("vaultSummaryGrid").innerHTML = items
      .map(
        ([k, v]) => `
        <div class="hunter-card">
          <div class="hunter-sub">${esc(k)}</div>
          <div class="hunter-name">${esc(v)}</div>
        </div>
      `
      )
      .join("");
  }
}

if ($("confirmPlayerClassBtn")) {
  $("confirmPlayerClassBtn").onclick = async () => {
    const playerClass = $("playerClassSelect")?.value || "นักรบ";
    try {
      const d = await api("/api/player/class", {
        method: "POST",
        body: JSON.stringify({ playerClass })
      });
      save = d.save;
      render();
      toast(`เลือกคลาส "${save.playerClass}" เรียบร้อยแล้ว`);
    } catch (e) {
      toast(e.message);
    }
  };
}

if ($("advanceClassBtn")) {
  $("advanceClassBtn").onclick = async () => {
    try {
      const d = await api("/api/player/advance", { method: "POST", body: "{}" });
      save = d.save;
      render();
      toast(`พัฒนาคลาสสำเร็จ: ${d.tierObj?.title || `ขั้นที่ ${save.playerClassTier}`}`);
    } catch (e) {
      toast(e.message);
    }
  };
}

if ($("unlockSecretClassBtn")) {
  $("unlockSecretClassBtn").onclick = async () => {
    try {
      const d = await api("/api/player/secret-class", { method: "POST", body: "{}" });
      save = d.save;
      render();
      toast(`ปลดล็อกคลาสลับ "${d.secretClass?.name || ""}" สำเร็จ!`);
    } catch (e) {
      toast(e.message);
    }
  };
}

if ($("exportSaveBtn")) {
  $("exportSaveBtn").onclick = () => {
    if (!save) return;
    const blob = new Blob([JSON.stringify(save, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `shadow-hunter-save-${$("playerName")?.textContent || "player"}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast("ดาวน์โหลดไฟล์ข้อมูลผู้เล่นแล้ว");
  };
}

if ($("importSaveFileInput")) {
  $("importSaveFileInput").onchange = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const d = await api("/api/save/import", {
        method: "POST",
        body: JSON.stringify({ saveData: parsed })
      });
      save = d.save;
      render();
      toast("นำเข้าข้อมูลผู้เล่นสำเร็จแล้ว");
    } catch (err) {
      toast(err.message || "นำเข้าไฟล์เซฟไม่สำเร็จ");
    } finally {
      e.target.value = "";
    }
  };
}

function renderMissions() {
  const list = catalog?.missions || [];
  const claimed = new Set(save.claimedMissions || []);
  $("missionList").innerHTML = list
    .map((m) => {
      const cur = Number(save[m.statKey] || 0);
      const done = cur >= m.target;
      const isClaimed = claimed.has(m.id);
      return `
        <div class="mission-row">
          <div>
            <div class="hunter-name">${esc(m.title)} (${Math.min(cur, m.target)}/${m.target})</div>
            <div class="card-sub">${esc(m.desc)} · รางวัล: +${m.rewardGold}G, +${m.rewardGems} Gems</div>
          </div>
          <button type="button" class="btn ${
            isClaimed ? "btn-ghost" : done ? "btn-gold" : "btn-ghost"
          }" ${isClaimed || !done ? "disabled" : ""} onclick="claimMission('${esc(m.id)}')">
            ${isClaimed ? "รับแล้ว" : done ? "รับรางวัล" : "ยังไม่ครบ"}
          </button>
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
    toast(`รับรางวัลภารกิจ +${d.claimed.rewardGold}G, +${d.claimed.rewardGems} Gems`);
  } catch (e) {
    toast(e.message);
  }
}

function renderShop() {
  const items = catalog?.shopItems || [];
  $("shopGrid").innerHTML = items
    .map(
      (it) => `
      <div class="hunter-card">
        <div class="hunter-name">${esc(it.name)}</div>
        <div class="hunter-sub">${esc(it.desc)}</div>
        <div class="hunter-actions">
          <button type="button" class="btn btn-gold" onclick="buyShopItem('${esc(it.id)}')">
            ซื้อ (${fmtNum(it.costGold)} Gold)
          </button>
        </div>
      </div>
    `
    )
    .join("");
}

async function buyShopItem(itemId) {
  try {
    const d = await api("/api/shop/buy", {
      method: "POST",
      body: JSON.stringify({ itemId })
    });
    save = d.save;
    render();
    if (d.rolled) {
      toast(`ซื้อสำเร็จ! ได้รับอุปกรณ์ [${d.rolled.rarity}] ${d.rolled.name}`);
    } else {
      toast(`ซื้อ ${d.bought.name} สำเร็จ`);
    }
  } catch (e) {
    toast(e.message);
  }
}

function renderLoginReward() {
  const rewards = catalog?.loginRewards || [];
  const claimedToday = save.loginClaimDate === catalog?.today;
  const streak = Number(save.loginStreak || 0);
  const nextIdx = streak % Math.max(1, rewards.length);

  $("loginRewardList").innerHTML = rewards
    .map((r, idx) => {
      const isNext = !claimedToday && idx === nextIdx;
      return `
        <div class="mission-row">
          <div>
            <div class="hunter-name">${esc(r.label)} ${isNext ? "· รับได้วันนี้" : ""}</div>
            <div class="card-sub">รางวัล: +${r.gold} Gold · +${r.gems} Gems</div>
          </div>
          <span class="squad-tag">${isNext ? "READY" : "DAILY"}</span>
        </div>
      `;
    })
    .join("");

  $("claimLoginBtn").disabled = claimedToday;
  $("claimLoginBtn").textContent = claimedToday
    ? "รับรางวัลวันนี้แล้ว"
    : "รับรางวัลล็อกอินวันนี้";
}

$("claimLoginBtn").onclick = async () => {
  try {
    const d = await api("/api/login-reward/claim", { method: "POST", body: "{}" });
    save = d.save;
    render();
    toast(`รับรางวัลล็อกอิน +${d.claimed.gold}G, +${d.claimed.gems} Gems`);
  } catch (e) {
    toast(e.message);
  }
};

function renderGuild() {
  const g = catalog?.guild;
  if (!g) {
    $("guildStatusBox").innerHTML = `<div class="card-sub">คุณยังไม่ได้สังกัดกิล — สร้างกิลใหม่หรือเข้าร่วมกิลด้านล่าง</div>`;
    $("donateGuildBtn").disabled = true;
    return;
  }
  $("guildStatusBox").innerHTML = `
    <div class="hunter-name">${esc(g.name)} (Lv.${g.level})</div>
    <div class="card-sub">EXP: ${g.exp}/${g.level * 100} · สมาชิก: ${g.memberCount} คน · ตำแหน่ง: ${esc(g.role)}</div>
  `;
  $("donateGuildBtn").disabled = false;
}

async function loadGuilds() {
  try {
    const d = await api("/api/guild/list");
    if (catalog) catalog.guild = d.currentGuild;
    renderGuild();
    const list = d.guilds || [];
    $("guildList").innerHTML = list.length
      ? list
          .map(
            (g) => `
          <div class="mission-row">
            <div>
              <div class="hunter-name">${esc(g.name)} (Lv.${g.level})</div>
              <div class="card-sub">EXP ${g.exp} · สมาชิก ${g.memberCount} คน</div>
            </div>
            <button type="button" class="btn btn-cyan" ${
              d.currentGuild ? "disabled" : ""
            } onclick="joinGuild(${g.id})">
              ${d.currentGuild ? "มีกิลแล้ว" : "เข้าร่วม"}
            </button>
          </div>
        `
          )
          .join("")
      : `<div class="card-sub">ยังไม่มีกิลในระบบ</div>`;
  } catch (e) {
    toast(e.message);
  }
}

$("createGuildBtn").onclick = async () => {
  const name = $("guildNameInput").value.trim();
  try {
    const d = await api("/api/guild/create", {
      method: "POST",
      body: JSON.stringify({ name })
    });
    if (catalog) catalog.guild = d.guild;
    $("guildNameInput").value = "";
    renderGuild();
    await loadGuilds();
    toast(`สร้างกิล "${d.guild.name}" สำเร็จ`);
  } catch (e) {
    toast(e.message);
  }
};

async function joinGuild(guildId) {
  try {
    const d = await api("/api/guild/join", {
      method: "POST",
      body: JSON.stringify({ guildId })
    });
    if (catalog) catalog.guild = d.guild;
    renderGuild();
    await loadGuilds();
    toast(`เข้าร่วมกิล "${d.guild.name}" สำเร็จ`);
  } catch (e) {
    toast(e.message);
  }
}

$("donateGuildBtn").onclick = async () => {
  try {
    const d = await api("/api/guild/donate", { method: "POST", body: "{}" });
    save = d.save;
    if (catalog) catalog.guild = d.guild;
    render();
    await loadGuilds();
    toast("บริจาค 200 Gold ให้กิลสำเร็จ (+50 Guild EXP)");
  } catch (e) {
    toast(e.message);
  }
};

function setBattleSpeed(spd) {
  playbackSpeed = spd;
  document.querySelectorAll(".speed-btn").forEach((b) => {
    b.classList.toggle("active", Number(b.dataset.speed) === spd);
  });
  if (isPlaying) {
    clearTimeout(stepTimer);
    scheduleNextStep();
  }
}

document.querySelectorAll(".speed-btn").forEach((b) => {
  b.onclick = () => setBattleSpeed(Number(b.dataset.speed) || 1);
});

$("btnPlayPause").onclick = () => {
  if (!battleState) return;
  if (isPlaying) {
    pauseBattlePlayback();
  } else {
    if (battleState.stepIndex >= battleState.events.length) {
      restartBattlePlayback();
    } else {
      resumeBattlePlayback();
    }
  }
};

$("btnStepForward").onclick = () => {
  if (!battleState) return;
  pauseBattlePlayback();
  stepBattleOnce();
};

$("btnSkipEnd").onclick = () => {
  if (!battleState) return;
  pauseBattlePlayback();
  while (battleState.stepIndex < battleState.events.length) {
    applyEventToState(battleState.events[battleState.stepIndex], false);
    battleState.stepIndex++;
  }
  renderBattleArena(null, null);
  finishBattleBanner();
};

$("btnReplay").onclick = () => restartBattlePlayback();

function pauseBattlePlayback() {
  isPlaying = false;
  clearTimeout(stepTimer);
  $("btnPlayPause").textContent = "▶ PLAY";
}

function resumeBattlePlayback() {
  isPlaying = true;
  $("btnPlayPause").textContent = "⏸ PAUSE";
  scheduleNextStep();
}

function restartBattlePlayback() {
  if (!lastBattlePayload) return;
  startBattlePlayback(
    lastBattlePayload.battle,
    lastBattlePayload.reward,
    lastBattlePayload.win
  );
}

function scheduleNextStep() {
  if (!isPlaying || !battleState) return;
  const delay = Math.round(780 / playbackSpeed);
  stepTimer = setTimeout(() => {
    if (!isPlaying || !battleState) return;
    if (battleState.stepIndex >= battleState.events.length) {
      pauseBattlePlayback();
      finishBattleBanner();
      return;
    }
    stepBattleOnce();
    scheduleNextStep();
  }, delay);
}

function startBattlePlayback(battle, reward, win) {
  clearTimeout(stepTimer);
  lastBattlePayload = { battle, reward, win };
  const units = {};
  [...(battle.initialAllies || []), ...(battle.initialEnemies || [])].forEach((u) => {
    units[u.instanceId] = {
      ...u,
      currentHp: u.maxHp,
      shield: u.shield || 0,
      ko: false
    };
  });

  battleState = {
    title: battle.title,
    danger: battle.danger,
    win,
    reward: reward || { gold: 0, exp: 0, gems: 0 },
    deadHunterNames: battle.deadHunterNames || [],
    allyIds: (battle.initialAllies || []).map((u) => u.instanceId),
    enemyIds: (battle.initialEnemies || []).map((u) => u.instanceId),
    units,
    events: battle.events || [],
    stepIndex: 0
  };

  $("battleStage").style.display = "block";
  $("battleTitle").textContent = `⚔ ${battle.title}`;
  $("battleDanger").textContent = battle.danger;
  $("battleLog").innerHTML = "";
  $("battleOutcomeBanner").innerHTML = "";

  renderBattleArena(null, null);
  isPlaying = true;
  $("btnPlayPause").textContent = "⏸ PAUSE";
  scheduleNextStep();
}

function stepBattleOnce() {
  if (!battleState || battleState.stepIndex >= battleState.events.length) {
    pauseBattlePlayback();
    finishBattleBanner();
    return;
  }
  const ev = battleState.events[battleState.stepIndex];
  battleState.stepIndex++;
  applyEventToState(ev, true);
  renderBattleArena(ev.attackerId, ev);

  if (battleState.stepIndex >= battleState.events.length) {
    pauseBattlePlayback();
    finishBattleBanner();
  }
}

function applyEventToState(ev, appendLog) {
  const target = battleState.units[ev.targetId];
  if (target) {
    target.currentHp = Math.max(0, Number(ev.targetHp ?? target.currentHp));
    target.maxHp = Math.max(1, Number(ev.targetMaxHp ?? target.maxHp));
    target.shield = Math.max(0, Number(ev.targetShield ?? 0));
    if (target.currentHp <= 0) target.ko = true;
  }
  if (appendLog && ev.log) {
    const logBox = $("battleLog");
    const line = document.createElement("div");
    line.className = "log-line";
    line.textContent = `[#${battleState.stepIndex}] ${ev.log}`;
    logBox.appendChild(line);
    logBox.scrollTop = logBox.scrollHeight;
  }
}

function renderBattleArena(activeAttackerId, lastEv) {
  const renderSide = (ids, isEnemy) =>
    ids
      .map((id) => {
        const u = battleState.units[id];
        if (!u) return "";
        const pct = Math.max(0, Math.min(100, Math.round((u.currentHp / u.maxHp) * 100)));
        const isAtk = activeAttackerId === id;
        const isHit = lastEv && lastEv.targetId === id && lastEv.type === "damage";
        const isHeal = lastEv && lastEv.targetId === id && lastEv.type !== "damage";

        let fxBadge = "";
        if (lastEv && lastEv.targetId === id) {
          if (lastEv.type === "damage") {
            fxBadge = `<div class="fx-pop dmg ${lastEv.isCrit ? "crit" : ""}">-${lastEv.amount}${
              lastEv.isCrit ? "!" : ""
            }</div>`;
          } else if (lastEv.type === "heal") {
            fxBadge = `<div class="fx-pop heal">+${lastEv.amount}</div>`;
          } else if (lastEv.type === "shield") {
            fxBadge = `<div class="fx-pop shield">🛡+${lastEv.amount}</div>`;
          }
        }

        const koLabel = u.ko
          ? (u.isPlayer ? " (หมดสติ)" : " (ร่วง)")
          : "";

        return `
          <div class="combatant ${isEnemy ? "enemy" : "ally"} ${u.isPlayer ? "player-unit" : ""} ${
          isAtk ? "is-attacking" : ""
        } ${isHit ? "is-hit" : ""} ${isHeal ? "is-healed" : ""} ${u.ko ? "is-ko" : ""}">
            ${fxBadge}
            ${portraitHtml(u.theme, u.name, "portrait-sm")}
            <div class="c-name">${esc(u.name)}${koLabel}</div>
            <div class="c-role">${esc(u.role)} · ${esc(u.rarity)}</div>
            <div class="hp-bar"><div class="hp-fill" style="width:${pct}%"></div></div>
            <div class="c-hp">HP ${u.currentHp}/${u.maxHp}${
          u.shield > 0 ? ` · โล่ ${u.shield}` : ""
        }</div>
          </div>
        `;
      })
      .join("");

  $("allySide").innerHTML = renderSide(battleState.allyIds, false);
  $("enemySide").innerHTML = renderSide(battleState.enemyIds, true);
}

function finishBattleBanner() {
  if (!battleState) return;
  const r = battleState.reward;
  const deadTxt = battleState.deadHunterNames.length
    ? `<div class="dead-alert">ลูกทีมที่ตายถาวรในด่านนี้: ${esc(
        battleState.deadHunterNames.join(", ")
      )}</div>`
    : "";
  $("battleOutcomeBanner").innerHTML = `
    <div class="outcome-box ${battleState.win ? "win" : "lose"}">
      <div class="outcome-title">${
        battleState.win ? "VICTORY — พิชิตด่านสำเร็จ!" : "DEFEAT — พ่ายแพ้ในการต่อสู้"
      }</div>
      <div class="card-sub">รางวัล: +${fmtNum(r.gold)} Gold · +${fmtNum(r.exp)} EXP · +${fmtNum(
    r.gems
  )} Gems</div>
      ${deadTxt}
    </div>
  `;
}

async function runDungeon(repeatMode) {
  const gateIndex = Number($("gateRankSelect")?.value ?? save.gateIndex ?? 0);
  const d = await api("/api/dungeon/clear", {
    method: "POST",
    body: JSON.stringify({ gateIndex, repeatMode })
  });
  save = d.save;
  render();
  startBattlePlayback(d.battle, d.reward, d.win);
}

$("fightBtn").onclick = async () => {
  stopAutoTower();
  try {
    await runDungeon(false);
  } catch (e) {
    toast(e.message);
  }
};

if ($("repeatGateBtn")) {
  $("repeatGateBtn").onclick = async () => {
    stopAutoTower();
    try {
      await runDungeon(true);
    } catch (e) {
      toast(e.message);
    }
  };
}

async function runStory(repeatMode) {
  const storyIndex = Number($("storySelect")?.value ?? save.storyIndex ?? 0);
  const d = await api("/api/story/clear", {
    method: "POST",
    body: JSON.stringify({ storyIndex, repeatMode })
  });
  save = d.save;
  render();
  startBattlePlayback(d.battle, d.reward, d.win);
}

if ($("storyFightBtn")) {
  $("storyFightBtn").onclick = async () => {
    stopAutoTower();
    try {
      await runStory(false);
    } catch (e) {
      toast(e.message);
    }
  };
}

if ($("storyRepeatBtn")) {
  $("storyRepeatBtn").onclick = async () => {
    stopAutoTower();
    try {
      await runStory(true);
    } catch (e) {
      toast(e.message);
    }
  };
}

$("dailyRunBtn").onclick = async () => {
  stopAutoTower();
  try {
    const d = await api("/api/daily-dungeon/run", { method: "POST", body: "{}" });
    save = d.save;
    render();
    startBattlePlayback(d.battle, d.reward, d.win);
    if (d.droppedEquip) {
      toast(`ดรอปอุปกรณ์ [${d.droppedEquip.rarity}] ${d.droppedEquip.name}`);
    }
  } catch (e) {
    toast(e.message);
  }
};

document.querySelectorAll(".arena-btn").forEach((btn) => {
  btn.onclick = async () => {
    stopAutoTower();
    const tier = Number(btn.dataset.tier) || 1;
    try {
      const d = await api("/api/arena/fight", {
        method: "POST",
        body: JSON.stringify({ tier })
      });
      save = d.save;
      render();
      startBattlePlayback(d.battle, d.reward, d.win);
    } catch (e) {
      toast(e.message);
    }
  };
});

initAuth();
