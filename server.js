const express = require("express");
const http = require("http");
const path = require("path");
const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const Database = require("better-sqlite3");
const session = require("express-session");
const SQLiteStore = require("connect-sqlite3")(session);
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const { Server } = require("socket.io");

const app = express();
app.set("trust proxy", 1);

const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;
const SESSION_SECRET =
  process.env.SESSION_SECRET ||
  "shadow-hunter-secret-" + crypto.randomBytes(24).toString("hex");

const db = new Database(path.join(__dirname, "shadow-hunter.db"));
db.pragma("journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS saves (
  user_id INTEGER PRIMARY KEY,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(user_id) REFERENCES users(id)
);
`);

const CLASS_SKILLS = {
  "นักรบ": [
    { id: "cleave", name: "Cleave", type: "damage", mult: 1.35, desc: "ฟันรุนแรง 135% ATK" },
    { id: "armor_break", name: "Armor Break", type: "debuff_dmg", mult: 1.15, desc: "ดาเมจ 115% และลด DEF เป้าหมาย 25%" },
    { id: "mutilate", name: "Mutilate", type: "damage", mult: 1.45, desc: "ฟันต่อเนื่อง 145% ATK" },
    { id: "battle_cry", name: "Battle Cry", type: "buff_atk", mult: 0.25, desc: "เพิ่ม ATK ตนเอง 25%" }
  ],
  "นักฆ่า": [
    { id: "vital_strike", name: "Vital Strike", type: "crit_dmg", mult: 1.40, critBonus: 0.45, desc: "ดาเมจ 140% โอกาสคริสูง" },
    { id: "shadow_step", name: "Shadow Step", type: "damage", mult: 1.30, desc: "พุ่งแทง 130% ATK" },
    { id: "bloodlust", name: "Bloodlust", type: "lifesteal", mult: 1.25, desc: "ดาเมจ 125% ดูดเลือด 30%" },
    { id: "ambush", name: "Ambush", type: "crit_dmg", mult: 1.55, critBonus: 0.30, desc: "ลอบโจมตี 155% ATK" }
  ],
  "แทงก์": [
    { id: "shield_bash", name: "Shield Bash", type: "def_dmg", mult: 1.50, desc: "ดาเมจ 150% จาก DEF" },
    { id: "iron_wall", name: "Iron Wall", type: "shield", mult: 0.30, desc: "สร้างโล่ 30% HP สูงสุด" },
    { id: "taunt", name: "Taunt", type: "shield", mult: 0.22, desc: "สร้างโล่ 22% HP" },
    { id: "heavy_slam", name: "Heavy Slam", type: "damage", mult: 1.15, desc: "ทุบเป้าหมาย 115% ATK" }
  ],
  "จอมเวท": [
    { id: "dragon_flame", name: "Dragon Flame", type: "aoe", mult: 1.05, desc: "โจมตีศัตรูทั้งหมด 105% ATK" },
    { id: "mana_drain", name: "Mana Drain", type: "lifesteal", mult: 1.20, desc: "ดาเมจเวท 120% ดูดเลือด 35%" },
    { id: "gravity_prison", name: "Gravity Prison", type: "debuff_dmg", mult: 1.15, desc: "ดาเมจเวท 115% ลด DEF เป้าหมาย" },
    { id: "arcane_blast", name: "Arcane Blast", type: "damage", mult: 1.50, desc: "ยิงอาคมเดี่ยว 150% ATK" }
  ],
  "ฮีลเลอร์": [
    { id: "healing_touch", name: "Healing Touch", type: "heal_single", mult: 1.40, desc: "ฮีลเพื่อน HP น้อยสุด 140% ATK" },
    { id: "group_blessing", name: "Group Blessing", type: "heal_all", mult: 0.75, desc: "ฮีลทั้งทีม 75% ATK" },
    { id: "purify_shield", name: "Purify & Shield", type: "shield_all", mult: 0.25, desc: "มอบโล่ให้ทั้งทีม 25% ATK" },
    { id: "vital_surge", name: "Vital Surge", type: "heal_single", mult: 1.75, desc: "ฮีลฉุกเฉิน 175% ATK" }
  ]
};

const CHARACTER_POOL = [
  { charId: "shadow_infantry", name: "ทหารเงา", rarity: "R", role: "นักรบ", theme: "shadow", stats: { hp: 115, atk: 24, def: 13, spd: 12 }, passive: { name: "Endless March", desc: "HP < 50% ดาเมจ +20%" } },
  { charId: "e_rank_hunter", name: "ฮันเตอร์แรงก์ E", rarity: "R", role: "แทงก์", theme: "hunter_e", stats: { hp: 135, atk: 19, def: 17, spd: 10 }, passive: { name: "Survival Instinct", desc: "ลดดาเมจแรก 35%" } },
  { charId: "goblin_scout", name: "กอบลินสอดแนม", rarity: "R", role: "นักฆ่า", theme: "goblin", stats: { hp: 100, atk: 26, def: 10, spd: 16 }, passive: { name: "Hit and Run", desc: "โอกาสคริติคอล +15%" } },
  { charId: "d_rank_healer", name: "ฮันเตอร์ฮีลแรงก์ D", rarity: "R", role: "ฮีลเลอร์", theme: "healer", stats: { hp: 120, atk: 22, def: 14, spd: 12 }, passive: { name: "Field Aid", desc: "ฮีลเป้า HP < 40% แรงขึ้น 20%" } },

  { charId: "kim_sangshik", name: "คิม ซังชิก", rarity: "SR", role: "แทงก์", theme: "hunter_e", stats: { hp: 185, atk: 32, def: 25, spd: 13 }, passive: { name: "Veteran's Resolve", desc: "เริ่มเกมมีโล่ 30 หน่วย" } },
  { charId: "hwang_dongsuk", name: "ฮวัง ดงซอก", rarity: "SR", role: "นักรบ", theme: "brute", stats: { hp: 195, atk: 40, def: 21, spd: 11 }, passive: { name: "Ruthless", desc: "ตีเป้าไม่เต็ม HP แรงขึ้น 20%" } },
  { charId: "shadow_knight", name: "อัศวินเงา", rarity: "SR", role: "นักรบ", theme: "shadow", stats: { hp: 180, atk: 38, def: 26, spd: 14 }, passive: { name: "Shadow Armor", desc: "รับดาเมจน้อยลง 15%" } },
  { charId: "lee_joohee", name: "อี จูฮี", rarity: "SR", role: "ฮีลเลอร์", theme: "healer", stats: { hp: 170, atk: 35, def: 21, spd: 15 }, passive: { name: "Cautious Healer", desc: "พลังฮีล +25%" } },

  { charId: "cha_haein", name: "ชา แฮอิน", rarity: "SSR", role: "นักฆ่า", theme: "cha", stats: { hp: 235, atk: 62, def: 29, spd: 24 }, passive: { name: "Sword Dancer", desc: "คริติคอลเจาะเกราะ 25%" } },
  { charId: "igris", name: "อิกริส", rarity: "SSR", role: "นักรบ", theme: "igris", stats: { hp: 255, atk: 64, def: 35, spd: 21 }, passive: { name: "Knight's Honor", desc: "ตีเป้า HP < 50% แรงขึ้น 35%" } },
  { charId: "beru", name: "เบลลอน", rarity: "SSR", role: "นักฆ่า", theme: "beru", stats: { hp: 245, atk: 68, def: 31, spd: 25 }, passive: { name: "Predator", desc: "ดูดเลือด 20% ทุกโจมตี" } },
  { charId: "tank_bear", name: "แทงค์", rarity: "SSR", role: "แทงก์", theme: "bear", stats: { hp: 315, atk: 46, def: 50, spd: 14 }, passive: { name: "Unbreakable Hide", desc: "สะท้อนดาเมจ 20%" } },
  { charId: "min_byunggu", name: "มิน บยองกู", rarity: "SSR", role: "ฮีลเลอร์", theme: "healer", stats: { hp: 240, atk: 54, def: 33, spd: 22 }, passive: { name: "Saint's Grace", desc: "ฮีลเพื่อนแล้วฮีลตัวเอง 25%" } },

  { charId: "sung_jinwoo", name: "ซอง จินอู", rarity: "UR", role: "นักฆ่า", theme: "jinwoo", stats: { hp: 370, atk: 92, def: 54, spd: 28 }, passive: { name: "Monarch's Domain", desc: "ATK ทีม +15% และดูดเลือด 15%" } },
  { charId: "antares", name: "อันทเรส", rarity: "UR", role: "จอมเวท", theme: "dragon", stats: { hp: 390, atk: 98, def: 50, spd: 23 }, passive: { name: "Dragon's Fear", desc: "ลด DEF ศัตรู 20% ตั้งแต่ต้น" } },
  { charId: "min_byunggu_ur", name: "มิน บยองกู (ร่างเต็มพลัง)", rarity: "UR", role: "ฮีลเลอร์", theme: "healer_ur", stats: { hp: 350, atk: 80, def: 50, spd: 25 }, passive: { name: "Sanctuary of Light", desc: "ฮีลทั้งทีม 25 HP ทุกเทิร์น" } }
];

const GATE_TIERS = [
  { rank: "E", title: "E-Rank Gate", subtitle: "เกตระดับต่ำ · ตายแล้วตายเลย!", danger: "ปกติ (Permadeath)", mult: 1.00, goldBase: 120, expBase: 30, gemBase: 30000 },
  { rank: "D", title: "D-Rank Gate", subtitle: "เกตระดับกลางต่ำ · ฮันเตอร์ที่ HP เหลือ 0 สูญหายถาวร", danger: "เฝ้าระวัง (Permadeath)", mult: 1.35, goldBase: 190, expBase: 45, gemBase: 4 },
  { rank: "C", title: "C-Rank Gate", subtitle: "เกตระดับกลาง · รังอสูรเงาสุดอันตราย", danger: "อันตราย (Permadeath)", mult: 1.80, goldBase: 280, expBase: 65, gemBase: 5 },
  { rank: "B", title: "B-Rank Gate", subtitle: "เกตระดับสูง · ป้อมอัศวินมืด", danger: "รุนแรง (Permadeath)", mult: 2.40, goldBase: 400, expBase: 95, gemBase: 7 },
  { rank: "A", title: "A-Rank Gate", subtitle: "เกตระดับวิกฤต · หุบเหวมังกรเพลิง", danger: "วิกฤต (Permadeath)", mult: 3.20, goldBase: 580, expBase: 140, gemBase: 9 },
  { rank: "S", title: "S-Rank / Red Gate", subtitle: "เกตระดับหายนะ · เกาะเจจู & ราชันอสูร", danger: "RED GATE (Permadeath)", mult: 4.30, goldBase: 900, expBase: 220, gemBase: 14 }
];

function getGateInfo(gateIndex) {
  const idx = Math.max(0, Math.min(GATE_TIERS.length - 1, Number(gateIndex) || 0));
  return { ...GATE_TIERS[idx], gateIndex: idx };
}

function createHunterInstance(template, customId = null) {
  const pool = CLASS_SKILLS[template.role] || CLASS_SKILLS["นักรบ"];
  const shuffled = [...pool].sort(() => 0.5 - Math.random());
  const skills = shuffled.slice(0, 2);
  const power = Math.round(
    template.stats.hp * 0.4 +
      template.stats.atk * 2.5 +
      template.stats.def * 1.5 +
      template.stats.spd
  );
  return {
    id: customId || "h_" + crypto.randomBytes(5).toString("hex"),
    charId: template.charId,
    name: template.name,
    rarity: template.rarity,
    role: template.role,
    theme: template.theme || "hunter_e",
    level: 1,
    power,
    stats: { ...template.stats },
    passive: { ...template.passive },
    skills
  };
}

function defaultSave() {
  const starter = createHunterInstance(CHARACTER_POOL[0], "hunter_001");
  return {
    level: 1,
    exp: 0,
    gold: 500,
    gems: 80,
    rank: "E",
    hunters: [starter],
    team: [starter.id],
    gateIndex: 0,
    deadCount: 0,
    pity: 0
  };
}

function normalizeSave(raw) {
  const base = defaultSave();
  const s = { ...base, ...(raw || {}) };
  if (!Array.isArray(s.hunters)) s.hunters = [];
  s.hunters = s.hunters.map((h, i) => {
    const tpl =
      CHARACTER_POOL.find((c) => c.charId === h.charId || c.name === h.name) ||
      CHARACTER_POOL[0];
    return {
      ...tpl,
      ...h,
      id: h.id || "h_" + i,
      theme: h.theme || tpl.theme || "hunter_e",
      stats: { ...tpl.stats, ...(h.stats || {}) },
      passive: { ...tpl.passive, ...(h.passive || {}) },
      skills:
        Array.isArray(h.skills) && h.skills.length
          ? h.skills
          : createHunterInstance(tpl).skills
    };
  });
  const validIds = new Set(s.hunters.map((h) => h.id));
  if (!Array.isArray(s.team)) s.team = [];
  s.team = s.team.filter((id) => validIds.has(id)).slice(0, 4);
  if (s.team.length === 0 && s.hunters.length > 0) {
    s.team = s.hunters.slice(0, 4).map((h) => h.id);
  }
  if (typeof s.gateIndex !== "number") {
    s.gateIndex = Math.max(
      0,
      Math.min(GATE_TIERS.length - 1, Math.floor(((Number(s.floor) || 1) - 1) / 3))
    );
  }
  if (typeof s.deadCount !== "number") s.deadCount = 0;
  return s;
}

const sessionMiddleware = session({
  store: new SQLiteStore({ db: "sessions.sqlite", dir: __dirname }),
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.RENDER === "true" || process.env.NODE_ENV === "production",
    maxAge: 7 * 24 * 60 * 60 * 1000
  }
});

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "32kb" }));
app.use(sessionMiddleware);
app.use(
  "/api",
  rateLimit({
    windowMs: 60_000,
    limit: 120,
    standardHeaders: true,
    legacyHeaders: false
  })
);
app.use(express.static(path.join(__dirname, "public")));

io.engine.use(sessionMiddleware);
const online = new Map();
io.on("connection", (socket) => {
  const user = socket.request.session.user;
  if (!user) return socket.disconnect(true);
  online.set(socket.id, { username: user.username, userId: user.id });
  io.emit(
    "online",
    [...new Map([...online.values()].map((x) => [x.userId, x.username])).values()]
  );
  socket.emit("system", {
    text: `ยินดีต้อนรับ ${user.username} สู่ SUMMON TO DIE: GATE EDITION (ตายแล้วตายเลย!)`
  });
  socket.on("chat", (msg) => {
    if (typeof msg !== "string") return;
    const clean = msg.trim().slice(0, 180);
    if (clean) io.emit("chat", { username: user.username, text: clean, at: Date.now() });
  });
  socket.on("disconnect", () => {
    online.delete(socket.id);
    io.emit(
      "online",
      [...new Map([...online.values()].map((x) => [x.userId, x.username])).values()]
    );
  });
});

const requireAuth = (req, res, next) =>
  req.session.user ? next() : res.status(401).json({ error: "กรุณาเข้าสู่ระบบก่อน" });

app.post("/api/register", async (req, res) => {
  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "");
  if (!/^[a-zA-Z0-9ก-๙_]{3,18}$/.test(username)) {
    return res
      .status(400)
      .json({ error: "ชื่อผู้ใช้ต้องมี 3–18 ตัวอักษร ใช้ตัวอักษร ตัวเลข หรือ _" });
  }
  if (password.length < 8 || password.length > 72) {
    return res.status(400).json({ error: "รหัสผ่านต้องมี 8–72 ตัวอักษร" });
  }
  try {
    const hash = await bcrypt.hash(password, 12);
    const info = db
      .prepare("INSERT INTO users(username,password_hash) VALUES(?,?)")
      .run(username, hash);
    const user = { id: Number(info.lastInsertRowid), username };
    db.prepare("INSERT INTO saves(user_id,data) VALUES(?,?)").run(
      user.id,
      JSON.stringify(defaultSave())
    );
    req.session.user = user;
    res.json({ user });
  } catch (e) {
    if (String(e).includes("UNIQUE")) {
      return res.status(409).json({ error: "ชื่อผู้ใช้นี้ถูกใช้แล้ว" });
    }
    res.status(500).json({ error: "สมัครสมาชิกไม่สำเร็จ" });
  }
});

app.post("/api/login", async (req, res) => {
  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "");
  const row = db.prepare("SELECT * FROM users WHERE username=?").get(username);
  if (!row || !(await bcrypt.compare(password, row.password_hash))) {
    return res.status(401).json({ error: "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง" });
  }
  req.session.user = { id: row.id, username: row.username };
  res.json({ user: req.session.user });
});

app.post("/api/logout", (req, res) =>
  req.session.destroy(() => res.json({ ok: true }))
);

app.get("/api/me", (req, res) => res.json({ user: req.session.user || null }));

app.get("/api/save", requireAuth, (req, res) => {
  const row = db
    .prepare("SELECT data FROM saves WHERE user_id=?")
    .get(req.session.user.id);
  const s = normalizeSave(row ? JSON.parse(row.data) : null);
  res.json({ save: s, gates: GATE_TIERS });
});

app.post("/api/team", requireAuth, (req, res) => {
  const id = req.session.user.id;
  const row = db.prepare("SELECT data FROM saves WHERE user_id=?").get(id);
  const s = normalizeSave(row ? JSON.parse(row.data) : null);
  const ids = Array.isArray(req.body.teamIds) ? req.body.teamIds.map(String) : [];
  const validIds = new Set(s.hunters.map((h) => h.id));
  const nextTeam = [...new Set(ids)].filter((x) => validIds.has(x)).slice(0, 4);
  if (nextTeam.length === 0) {
    return res.status(400).json({ error: "ต้องเลือกฮันเตอร์ลงทีมอย่างน้อย 1 ตัว" });
  }
  s.team = nextTeam;
  db.prepare("UPDATE saves SET data=?,updated_at=CURRENT_TIMESTAMP WHERE user_id=?").run(
    JSON.stringify(s),
    id
  );
  res.json({ save: s });
});

app.post("/api/gate/select", requireAuth, (req, res) => {
  const id = req.session.user.id;
  const row = db.prepare("SELECT data FROM saves WHERE user_id=?").get(id);
  const s = normalizeSave(row ? JSON.parse(row.data) : null);
  const idx = Number(req.body.gateIndex);
  if (!Number.isInteger(idx) || idx < 0 || idx >= GATE_TIERS.length) {
    return res.status(400).json({ error: "แรงก์เกตไม่ถูกต้อง" });
  }
  s.gateIndex = idx;
  db.prepare("UPDATE saves SET data=?,updated_at=CURRENT_TIMESTAMP WHERE user_id=?").run(
    JSON.stringify(s),
    id
  );
  res.json({ save: s, gate: getGateInfo(idx) });
});

app.post("/api/summon", requireAuth, (req, res) => {
  const id = req.session.user.id;
  const row = db.prepare("SELECT data FROM saves WHERE user_id=?").get(id);
  const s = normalizeSave(row ? JSON.parse(row.data) : null);
  if (s.gems < 10) {
    return res.status(400).json({ error: "เพชรไม่เพียงพอ ต้องใช้ 10 เพชร" });
  }
  s.gems -= 10;
  s.pity = (s.pity || 0) + 1;
  const r = Math.random();
  const rarity =
    s.pity >= 35
      ? "UR"
      : r < 0.05
      ? "UR"
      : r < 0.18
      ? "SSR"
      : r < 0.45
      ? "SR"
      : "R";
  const pool = CHARACTER_POOL.filter((x) => x.rarity === rarity);
  const template = pool[Math.floor(Math.random() * pool.length)];
  const hero = createHunterInstance(template);
  s.hunters.push(hero);
  if (s.team.length < 4) s.team.push(hero.id);
  if (rarity === "UR" || rarity === "SSR") s.pity = 0;
  db.prepare("UPDATE saves SET data=?,updated_at=CURRENT_TIMESTAMP WHERE user_id=?").run(
    JSON.stringify(s),
    id
  );
  res.json({ hero, save: s });
});

function simulateGateBattle(s, gateInfo) {
  const orderedHunters = [
    ...s.team.map((tid) => s.hunters.find((h) => h.id === tid)).filter(Boolean),
    ...s.hunters.filter((h) => !s.team.includes(h.id))
  ].slice(0, 4);

  const team = orderedHunters.map((h, idx) => {
    const base = h.stats || { hp: 120, atk: 24, def: 12, spd: 12 };
    const lvScale = 1 + ((h.level || 1) - 1) * 0.12;
    const maxHp = Math.round(base.hp * lvScale);
    return {
      hunterId: h.id,
      instanceId: "ally_" + idx,
      side: "ally",
      charId: h.charId || "default",
      name: h.name,
      rarity: h.rarity,
      role: h.role,
      theme: h.theme || "hunter_e",
      maxHp,
      currentHp: maxHp,
      shield: h.charId === "kim_sangshik" ? 30 : 0,
      atk: Math.round(base.atk * lvScale),
      def: Math.round(base.def * lvScale),
      spd: base.spd,
      skills:
        h.skills && h.skills.length
          ? h.skills
          : CLASS_SKILLS["นักรบ"].slice(0, 2),
      passiveUsed: false
    };
  });

  const scale = gateInfo.mult;
  const enemies = [
    {
      instanceId: "enemy_0",
      side: "enemy",
      charId: "gate_mob",
      name: `อสูรในเกต [${gateInfo.rank}]`,
      rarity: gateInfo.rank === "S" ? "SR" : "R",
      role: "นักรบ",
      theme: gateInfo.rank === "S" ? "shadow" : "goblin",
      maxHp: Math.round(125 * scale),
      currentHp: Math.round(125 * scale),
      shield: 0,
      atk: Math.round(21 * scale),
      def: Math.round(10 * scale),
      spd: 11,
      skills: [CLASS_SKILLS["นักรบ"][0]]
    },
    {
      instanceId: "enemy_1",
      side: "enemy",
      charId: "gate_boss",
      name: `บอสผู้เฝ้าเกต ${gateInfo.rank}`,
      rarity: gateInfo.rank === "S" || gateInfo.rank === "A" ? "UR" : "SSR",
      role: "จอมเวท",
      theme: gateInfo.rank === "S" ? "dragon" : "brute",
      maxHp: Math.round(195 * scale),
      currentHp: Math.round(195 * scale),
      shield: 0,
      atk: Math.round(27 * scale),
      def: Math.round(14 * scale),
      spd: 14,
      skills: [CLASS_SKILLS["นักรบ"][1], CLASS_SKILLS["จอมเวท"][0]]
    }
  ];

  if (team.some((a) => a.charId === "sung_jinwoo")) {
    team.forEach((a) => {
      a.atk = Math.round(a.atk * 1.15);
    });
  }
  if (team.some((a) => a.charId === "antares")) {
    enemies.forEach((e) => {
      e.def = Math.round(e.def * 0.8);
    });
  }

  const events = [];
  let turn = 0;

  while (
    turn < 15 &&
    team.some((a) => a.currentHp > 0) &&
    enemies.some((e) => e.currentHp > 0)
  ) {
    turn++;
    team.forEach((a) => {
      if (a.currentHp > 0 && a.charId === "min_byunggu_ur") {
        team
          .filter((x) => x.currentHp > 0)
          .forEach((ally) => {
            ally.currentHp = Math.min(ally.maxHp, ally.currentHp + 25);
            events.push({
              type: "heal",
              attackerId: a.instanceId,
              targetId: ally.instanceId,
              skillName: "Sanctuary of Light",
              amount: 25,
              targetHp: ally.currentHp,
              targetMaxHp: ally.maxHp,
              targetShield: ally.shield,
              log: `[พาสซีพ] ${a.name} ฟื้นฟู ${ally.name} +25 HP (${ally.currentHp}/${ally.maxHp})`
            });
          });
      }
    });

    const allUnits = [...team, ...enemies]
      .filter((u) => u.currentHp > 0)
      .sort((a, b) => b.spd - a.spd);

    for (const actor of allUnits) {
      if (actor.currentHp <= 0) continue;
      const allies =
        actor.side === "ally"
          ? team.filter((u) => u.currentHp > 0)
          : enemies.filter((u) => u.currentHp > 0);
      const foes =
        actor.side === "ally"
          ? enemies.filter((u) => u.currentHp > 0)
          : team.filter((u) => u.currentHp > 0);
      if (!foes.length) break;

      const skill = actor.skills[Math.floor(Math.random() * actor.skills.length)];

      if (
        skill.type.startsWith("heal") ||
        skill.type === "shield_all" ||
        skill.type === "shield"
      ) {
        let healTargets = [];
        if (skill.type === "heal_all" || skill.type === "shield_all") {
          healTargets = allies;
        } else if (skill.type === "shield") {
          healTargets = [actor];
        } else {
          const lowest = [...allies].sort(
            (a, b) => a.currentHp / a.maxHp - b.currentHp / b.maxHp
          )[0];
          healTargets = [lowest];
        }

        healTargets.forEach((t) => {
          if (skill.type.includes("shield")) {
            const shieldAdd = Math.round(
              (skill.type === "shield" ? actor.maxHp : actor.atk) * skill.mult
            );
            t.shield += shieldAdd;
            events.push({
              type: "shield",
              attackerId: actor.instanceId,
              targetId: t.instanceId,
              skillName: skill.name,
              amount: shieldAdd,
              targetHp: t.currentHp,
              targetMaxHp: t.maxHp,
              targetShield: t.shield,
              log: `${actor.name} ใช้ ${skill.name} สร้างโล่ให้ ${t.name} +${shieldAdd}`
            });
          } else {
            let healMult = skill.mult;
            if (actor.charId === "lee_joohee") healMult *= 1.25;
            if (actor.charId === "d_rank_healer" && t.currentHp < t.maxHp * 0.4) {
              healMult *= 1.2;
            }
            const healAmt = Math.max(10, Math.round(actor.atk * healMult));
            t.currentHp = Math.min(t.maxHp, t.currentHp + healAmt);
            events.push({
              type: "heal",
              attackerId: actor.instanceId,
              targetId: t.instanceId,
              skillName: skill.name,
              amount: healAmt,
              targetHp: t.currentHp,
              targetMaxHp: t.maxHp,
              targetShield: t.shield,
              log: `${actor.name} ใช้ ${skill.name} ฮีล ${t.name} +${healAmt} HP (${t.currentHp}/${t.maxHp})`
            });

            if (actor.charId === "min_byunggu" && actor.instanceId !== t.instanceId) {
              const selfHeal = Math.round(healAmt * 0.25);
              actor.currentHp = Math.min(actor.maxHp, actor.currentHp + selfHeal);
              events.push({
                type: "heal",
                attackerId: actor.instanceId,
                targetId: actor.instanceId,
                skillName: "Saint's Grace",
                amount: selfHeal,
                targetHp: actor.currentHp,
                targetMaxHp: actor.maxHp,
                targetShield: actor.shield,
                log: `[พาสซีพ] ${actor.name} ฮีลตัวเอง +${selfHeal} HP (${actor.currentHp}/${actor.maxHp})`
              });
            }
          }
        });
        continue;
      }

      const hitTargets =
        skill.type === "aoe"
          ? foes
          : [foes[Math.floor(Math.random() * foes.length)]];

      hitTargets.forEach((target) => {
        if (target.currentHp <= 0) return;

        const atkStat = skill.type === "def_dmg" ? actor.def : actor.atk;
        if (skill.type === "buff_atk") actor.atk = Math.round(actor.atk * 1.25);
        if (skill.type === "debuff_dmg") target.def = Math.round(target.def * 0.75);

        let mult = skill.mult;
        if (actor.charId === "shadow_infantry" && actor.currentHp < actor.maxHp * 0.5) {
          mult *= 1.2;
        }
        if (actor.charId === "hwang_dongsuk" && target.currentHp < target.maxHp) {
          mult *= 1.2;
        }
        if (actor.charId === "igris" && target.currentHp < target.maxHp * 0.5) {
          mult *= 1.35;
        }

        const critChance =
          0.15 + (skill.critBonus || 0) + (actor.charId === "goblin_scout" ? 0.15 : 0);
        const isCrit = Math.random() < critChance;

        let effectiveDef = target.def;
        if (actor.charId === "cha_haein" && isCrit) effectiveDef *= 0.75;

        let rawDmg = atkStat * mult - effectiveDef * 0.45;
        if (isCrit) rawDmg *= 1.5;

        if (target.charId === "e_rank_hunter" && !target.passiveUsed) {
          rawDmg *= 0.65;
          target.passiveUsed = true;
        }
        if (target.charId === "shadow_knight") rawDmg *= 0.85;

        const finalDmg = Math.max(5, Math.round(rawDmg));

        let hpLoss = finalDmg;
        if (target.shield > 0) {
          if (target.shield >= finalDmg) {
            target.shield -= finalDmg;
            hpLoss = 0;
          } else {
            hpLoss = finalDmg - target.shield;
            target.shield = 0;
          }
        }
        target.currentHp = Math.max(0, target.currentHp - hpLoss);

        events.push({
          type: "damage",
          attackerId: actor.instanceId,
          targetId: target.instanceId,
          skillName: skill.name,
          amount: finalDmg,
          isCrit,
          targetHp: target.currentHp,
          targetMaxHp: target.maxHp,
          targetShield: target.shield,
          log: `${actor.name} ใช้ ${skill.name} ใส่ ${target.name} -${finalDmg}${
            isCrit ? " (CRIT!)" : ""
          } (${target.currentHp}/${target.maxHp})${
            target.side === "ally" && target.currentHp <= 0 ? " [ตายถาวร!]" : ""
          }`
        });

        if (
          skill.type === "lifesteal" ||
          actor.charId === "beru" ||
          actor.charId === "sung_jinwoo"
        ) {
          const drainRate =
            skill.type === "lifesteal"
              ? 0.3
              : actor.charId === "beru"
              ? 0.2
              : 0.15;
          const drainAmt = Math.max(1, Math.round(finalDmg * drainRate));
          actor.currentHp = Math.min(actor.maxHp, actor.currentHp + drainAmt);
          events.push({
            type: "heal",
            attackerId: actor.instanceId,
            targetId: actor.instanceId,
            skillName: "ดูดเลือด",
            amount: drainAmt,
            targetHp: actor.currentHp,
            targetMaxHp: actor.maxHp,
            targetShield: actor.shield,
            log: `${actor.name} ดูดเลือด +${drainAmt} HP (${actor.currentHp}/${actor.maxHp})`
          });
        }

        if (target.charId === "tank_bear" && finalDmg > 0) {
          const refDmg = Math.max(1, Math.round(finalDmg * 0.2));
          actor.currentHp = Math.max(0, actor.currentHp - refDmg);
          events.push({
            type: "damage",
            attackerId: target.instanceId,
            targetId: actor.instanceId,
            skillName: "Unbreakable Hide",
            amount: refDmg,
            isCrit: false,
            targetHp: actor.currentHp,
            targetMaxHp: actor.maxHp,
            targetShield: actor.shield,
            log: `[พาสซีพ] ${target.name} สะท้อนดาเมจใส่ ${actor.name} -${refDmg}${
              actor.side === "ally" && actor.currentHp <= 0 ? " [ตายถาวร!]" : ""
            }`
          });
        }
      });
    }
  }

  const deadAllies = team.filter((a) => a.currentHp <= 0);
  const win = enemies.every((e) => e.currentHp <= 0);
  const mapUnit = (u) => ({
    instanceId: u.instanceId,
    name: u.name,
    rarity: u.rarity,
    role: u.role,
    theme: u.theme,
    maxHp: u.maxHp,
    shield: u.shield
  });

  return {
    win,
    gate: gateInfo,
    deadHunterIds: deadAllies.map((a) => a.hunterId),
    deadHunterNames: deadAllies.map((a) => a.name),
    initialAllies: team.map(mapUnit),
    initialEnemies: enemies.map(mapUnit),
    events
  };
}

app.post("/api/dungeon/clear", requireAuth, (req, res) => {
  const id = req.session.user.id;
  const row = db.prepare("SELECT data FROM saves WHERE user_id=?").get(id);
  const s = normalizeSave(row ? JSON.parse(row.data) : null);
  if (s.hunters.length === 0) {
    return res
      .status(400)
      .json({ error: "ไม่มีฮันเตอร์เหลืออยู่ กรุณาอัญเชิญฮันเตอร์ใหม่ก่อนบุกเกต" });
  }

  const gateInfo = getGateInfo(s.gateIndex);
  const battle = simulateGateBattle(s, gateInfo);

  // กลไก Permadeath (ตายถาวรแบบ SUMMON TO DIE): ฮันเตอร์ที่ HP เหลือ 0 ถูกลบถาวร
  if (battle.deadHunterIds.length > 0) {
    const deadSet = new Set(battle.deadHunterIds);
    s.hunters = s.hunters.filter((h) => !deadSet.has(h.id));
    s.team = s.team.filter((tid) => !deadSet.has(tid));
    s.deadCount = (s.deadCount || 0) + battle.deadHunterIds.length;
    if (s.team.length === 0 && s.hunters.length > 0) {
      s.team = [s.hunters[0].id];
    }
  }

  let reward = { gold: 0, exp: 0, gems: 0 };
  if (battle.win) {
    reward = {
      gold: gateInfo.goldBase,
      exp: gateInfo.expBase,
      gems: gateInfo.gemBase
    };
    s.gold += reward.gold;
    s.gems += reward.gems;
    s.exp += reward.exp;
    while (s.exp >= s.level * 100) {
      s.exp -= s.level * 100;
      s.level++;
      s.hunters.forEach((h) => {
        h.level = (h.level || 1) + 1;
      });
      s.rank =
        s.level >= 30
          ? "S"
          : s.level >= 20
          ? "A"
          : s.level >= 12
          ? "B"
          : s.level >= 6
          ? "C"
          : s.level >= 3
          ? "D"
          : "E";
    }
    if (s.gateIndex < GATE_TIERS.length - 1) s.gateIndex++;
  }

  db.prepare("UPDATE saves SET data=?,updated_at=CURRENT_TIMESTAMP WHERE user_id=?").run(
    JSON.stringify(s),
    id
  );

  res.json({ win: battle.win, battle, reward, save: s });
});

app.get("*", (req, res) =>
  res.sendFile(path.join(__dirname, "public", "index.html"))
);

server.listen(PORT, () =>
  console.log(`SHADOW HUNTER running on http://localhost:${PORT}`)
);
