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
app.set("trust proxy", 1); // แก้ ValidationError บน Render
const server = http.createServer(app);
const io = new Server(server);
const PORT = process.env.PORT || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET || "replace-this-secret-before-deploying-" + crypto.randomBytes(24).toString("hex");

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

// ==========================================
// 1. กองสกิลแบ่งตามสายอาชีพ (สุ่ม 2 สกิลเมื่อได้ตัวละคร)
// ==========================================
const CLASS_SKILLS = {
  "นักรบ": [
    { id: "cleave", name: "Cleave (ฟันผ่า)", type: "damage", mult: 1.35, desc: "โจมตีรุนแรง 135% ของ ATK" },
    { id: "armor_break", name: "Armor Break (ทลายเกราะ)", type: "debuff_dmg", mult: 1.15, desc: "ดาเมจ 115% และลด DEF ศัตรู 30%" },
    { id: "mutilate", name: "Mutilate (กระหน่ำฟัน)", type: "damage", mult: 1.45, desc: "ฟันต่อเนื่องสร้างดาเมจ 145%" },
    { id: "battle_cry", name: "Battle Cry (คำรามปลุกใจ)", type: "buff_atk", mult: 0.30, desc: "เพิ่ม ATK ตนเอง 30% และโจมตีปกติ" }
  ],
  "นักฆ่า": [
    { id: "vital_strike", name: "Vital Strike (จู่โจมจุดตาย)", type: "crit_dmg", mult: 1.40, critBonus: 0.45, desc: "ดาเมจ 140% โอกาสคริติคอลสูง" },
    { id: "shadow_step", name: "Shadow Step (ก้าวพริบตา)", type: "damage", mult: 1.30, desc: "พุ่งแทงความเร็วสูง 130% ของ ATK" },
    { id: "bloodlust", name: "Bloodlust (กระหายเลือด)", type: "lifesteal", mult: 1.25, desc: "ดาเมจ 125% และดูดเลือด 30%" },
    { id: "ambush", name: "Ambush (ลอบเร้น)", type: "crit_dmg", mult: 1.55, critBonus: 0.30, desc: "ลอบโจมตีสร้างดาเมจ 155%" }
  ],
  "แทงก์": [
    { id: "shield_bash", name: "Shield Bash (กระแทกโล่)", type: "def_dmg", mult: 1.50, desc: "สร้างดาเมจ 150% จากค่า DEF" },
    { id: "iron_wall", name: "Iron Wall (กำแพงเหล็ก)", type: "shield", mult: 0.30, desc: "สร้างโล่ป้องกัน 30% ของ HP สูงสุด" },
    { id: "taunt", name: "Taunt (ยั่วยุ)", type: "shield", mult: 0.20, desc: "สร้างโล่ 20% HP และดึงดูดการโจมตี" },
    { id: "heavy_slam", name: "Heavy Slam (ทุบปฐพี)", type: "damage", mult: 1.15, desc: "โจมตีหนัก 115% ของ ATK" }
  ],
  "จอมเวท": [
    { id: "dragon_flame", name: "Dragon Flame (เพลิงมังกร)", type: "aoe", mult: 1.05, desc: "เผาผลาญศัตรูทั้งหมด 105% ของ ATK" },
    { id: "mana_drain", name: "Mana Drain (ดูดกลืนพลัง)", type: "lifesteal", mult: 1.20, desc: "ดาเมจเวท 120% ฟื้นฟู HP 35%" },
    { id: "gravity_prison", name: "Gravity Prison (กรงแรงโน้มถ่วง)", type: "debuff_dmg", mult: 1.15, desc: "ดาเมจเวท 115% ลดเกราะศัตรู" },
    { id: "arcane_blast", name: "Arcane Blast (ระเบิดอาคม)", type: "damage", mult: 1.50, desc: "ยิงพลังเวทเดี่ยว 150% ของ ATK" }
  ],
  "ฮีลเลอร์": [
    { id: "healing_touch", name: "Healing Touch (สัมผัสฟื้นฟู)", type: "heal_single", mult: 1.40, desc: "ฟื้นฟู HP เพื่อนที่เลือดน้อยสุด 140% ATK" },
    { id: "group_blessing", name: "Group Blessing (พรคุ้มครอง)", type: "heal_all", mult: 0.75, desc: "ฟื้นฟู HP ทั้งทีม 75% ของ ATK" },
    { id: "purify_shield", name: "Purify & Shield (เกราะศักดิ์สิทธิ์)", type: "shield_all", mult: 0.25, desc: "มอบโล่ป้องกันให้ทีม 25% ของ ATK" },
    { id: "vital_surge", name: "Vital Surge (กระแสพลังชีวิต)", type: "heal_single", mult: 1.75, desc: "ฟื้นฟูฉุกเฉิน 175% ของ ATK" }
  ]
};

// ==========================================
// 2. รายชื่อตัวละคร Solo Leveling ระดับ R - UR พร้อมพาสซีพ
// ==========================================
const CHARACTER_POOL = [
  // R
  { charId: "shadow_infantry", name: "ทหารเงาทั่วไป", rarity: "R", role: "นักรบ", stats: { hp: 110, atk: 22, def: 12, spd: 12 }, passive: { name: "Endless March", desc: "เมื่อ HP ต่ำกว่า 50% ดาเมจเพิ่มขึ้น 20%" } },
  { charId: "e_rank_hunter", name: "ฮันเตอร์แรงก์ E", rarity: "R", role: "แทงก์", stats: { hp: 130, atk: 18, def: 16, spd: 10 }, passive: { name: "Survival Instinct", desc: "ลดดาเมจที่ได้รับครั้งแรกในเกม 35%" } },
  { charId: "goblin_scout", name: "กอบลินสอดแนม", rarity: "R", role: "นักฆ่า", stats: { hp: 95, atk: 25, def: 9, spd: 16 }, passive: { name: "Hit and Run", desc: "เพิ่มโอกาสคริติคอล 15%" } },
  { charId: "d_rank_healer", name: "ฮันเตอร์แรงก์ D สายสนับสนุน", rarity: "R", role: "ฮีลเลอร์", stats: { hp: 115, atk: 20, def: 13, spd: 12 }, passive: { name: "Field Aid", desc: "ฮีลเป้าหมายที่ HP ต่ำกว่า 40% แรงขึ้น 20%" } },
  // SR
  { charId: "kim_sangshik", name: "คิม ซังชิก", rarity: "SR", role: "แทงก์", stats: { hp: 180, atk: 30, def: 24, spd: 13 }, passive: { name: "Veteran's Resolve", desc: "เริ่มเกมได้รับโล่ป้องกัน 30 หน่วย" } },
  { charId: "hwang_dongsuk", name: "ฮวัง ดงซอก", rarity: "SR", role: "นักรบ", stats: { hp: 190, atk: 38, def: 20, spd: 11 }, passive: { name: "Ruthless", desc: "สร้างดาเมจแรงขึ้น 20% ใส่เป้าหมายที่บาดเจ็บ" } },
  { charId: "shadow_knight", name: "อัศวินเงาชั้นสูง", rarity: "SR", role: "นักรบ", stats: { hp: 175, atk: 36, def: 25, spd: 14 }, passive: { name: "Shadow Armor", desc: "ลดความเสียหายที่ได้รับลง 15%" } },
  { charId: "lee_joohee", name: "อี จูฮี", rarity: "SR", role: "ฮีลเลอร์", stats: { hp: 165, atk: 32, def: 20, spd: 15 }, passive: { name: "Cautious Healer", desc: "ประสิทธิภาพการฮีลเพิ่มขึ้น 25%" } },
  // SSR
  { charId: "cha_haein", name: "ชา แฮอิน", rarity: "SSR", role: "นักฆ่า", stats: { hp: 230, atk: 58, def: 28, spd: 24 }, passive: { name: "Sword Dancer", desc: "โจมตีติดคริติคอลแรงขึ้นและเจาะเกราะ 25%" } },
  { charId: "igris", name: "อิกริส", rarity: "SSR", role: "นักรบ", stats: { hp: 250, atk: 60, def: 34, spd: 21 }, passive: { name: "Knight's Honor", desc: "โจมตีศัตรูที่ HP ต่ำกว่า 50% แรงขึ้น 35%" } },
  { charId: "beru", name: "เบลลอน", rarity: "SSR", role: "นักฆ่า", stats: { hp: 240, atk: 64, def: 30, spd: 25 }, passive: { name: "Predator", desc: "ดูดเลือด 20% จากทุกการโจมตี" } },
  { charId: "tank_bear", name: "แทงค์", rarity: "SSR", role: "แทงก์", stats: { hp: 310, atk: 44, def: 48, spd: 14 }, passive: { name: "Unbreakable Hide", desc: "สะท้อนดาเมจ 20% กลับใส่ผู้โจมตี" } },
  { charId: "min_byunggu", name: "มิน บยองกู", rarity: "SSR", role: "ฮีลเลอร์", stats: { hp: 235, atk: 50, def: 32, spd: 22 }, passive: { name: "Saint's Grace", desc: "เมื่อฮีลเพื่อน จะฟื้นฟู HP ตัวเอง 25% ของยอดฮีล" } },
  // UR
  { charId: "sung_jinwoo", name: "ซอง จินอู", rarity: "UR", role: "นักฆ่า", stats: { hp: 360, atk: 88, def: 52, spd: 28 }, passive: { name: "Monarch's Domain", desc: "เพิ่ม ATK 15% ให้ทั้งทีม และดูดเลือด 15%" } },
  { charId: "antares", name: "อันทเรส", rarity: "UR", role: "จอมเวท", stats: { hp: 380, atk: 95, def: 48, spd: 23 }, passive: { name: "Dragon's Fear", desc: "ลด DEF ของศัตรูทั้งหมดลง 20% ตั้งแต่เริ่มสู้" } },
  { charId: "min_byunggu_ur", name: "มิน บยองกู (ร่างเต็มพลัง)", rarity: "UR", role: "ฮีลเลอร์", stats: { hp: 340, atk: 76, def: 48, spd: 25 }, passive: { name: "Sanctuary of Light", desc: "ฟื้นฟู HP ทั้งทีมอัตโนมัติ 25 หน่วยทุกเทิร์น" } }
];

function createHunterInstance(template, customId = null) {
  const pool = CLASS_SKILLS[template.role] || CLASS_SKILLS["นักรบ"];
  const shuffled = [...pool].sort(() => 0.5 - Math.random());
  const skills = shuffled.slice(0, 2);
  const power = Math.round(template.stats.hp * 0.4 + template.stats.atk * 2.5 + template.stats.def * 1.5 + template.stats.spd);
  return {
    id: customId || "h_" + crypto.randomBytes(5).toString("hex"),
    charId: template.charId,
    name: template.name,
    rarity: template.rarity,
    role: template.role,
    level: 1,
    power,
    stats: { ...template.stats },
    passive: { ...template.passive },
    skills
  };
}

const defaultSave = () => ({
  level: 1, exp: 0, gold: 500, gems: 50, rank: "E",
  hunters: [createHunterInstance(CHARACTER_POOL[0], "hunter_001")],
  inventory: [], floor: 1, shadows: [], pity: 0
});

const sessionMiddleware = session({
  store: new SQLiteStore({ db: "sessions.sqlite", dir: __dirname }),
  secret: SESSION_SECRET, resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 7*24*60*60*1000 }
});
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({limit:"32kb"}));
app.use(sessionMiddleware);
app.use("/api", rateLimit({windowMs: 60_000, limit: 100, standardHeaders: true, legacyHeaders: false}));
app.use(express.static(path.join(__dirname, "public")));

io.engine.use(sessionMiddleware);
const online = new Map();
io.on("connection", socket => {
  const user = socket.request.session.user;
  if (!user) return socket.disconnect(true);
  online.set(socket.id, {username:user.username, userId:user.id});
  io.emit("online", [...new Map([...online.values()].map(x=>[x.userId,x.username])).values()]);
  socket.emit("system", {text:`ยินดีต้อนรับ ${user.username} เข้าสู่ห้องนักล่า`});
  socket.on("chat", msg => {
    if (typeof msg !== "string") return;
    const clean = msg.trim().slice(0,180);
    if (clean) io.emit("chat", {username:user.username, text:clean, at:Date.now()});
  });
  socket.on("disconnect", () => {
    online.delete(socket.id);
    io.emit("online", [...new Map([...online.values()].map(x=>[x.userId,x.username])).values()]);
  });
});

const requireAuth = (req,res,next) => req.session.user ? next() :
