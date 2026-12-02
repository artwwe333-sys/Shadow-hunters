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

const requireAuth = (req,res,next) => req.session.user ? next() : res.status(401).json({error:"กรุณาเข้าสู่ระบบก่อน"});

app.post("/api/register", async (req,res) => {
  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "");
  if (!/^[a-zA-Z0-9ก-๙_]{3,18}$/.test(username)) return res.status(400).json({error:"ชื่อผู้ใช้ต้องมี 3–18 ตัวอักษร ใช้ตัวอักษร ตัวเลข หรือ _"});
  if (password.length < 8 || password.length > 72) return res.status(400).json({error:"รหัสผ่านต้องมี 8–72 ตัวอักษร"});
  try {
    const hash = await bcrypt.hash(password, 12);
    const info = db.prepare("INSERT INTO users(username,password_hash) VALUES(?,?)").run(username, hash);
    const user = {id:Number(info.lastInsertRowid), username};
    db.prepare("INSERT INTO saves(user_id,data) VALUES(?,?)").run(user.id, JSON.stringify(defaultSave()));
    req.session.user = user;
    res.json({user});
  } catch(e) {
    if (String(e).includes("UNIQUE")) return res.status(409).json({error:"ชื่อผู้ใช้นี้ถูกใช้แล้ว"});
    res.status(500).json({error:"สมัครสมาชิกไม่สำเร็จ"});
  }
});

app.post("/api/login", async (req,res) => {
  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "");
  const row = db.prepare("SELECT * FROM users WHERE username=?").get(username);
  if (!row || !(await bcrypt.compare(password,row.password_hash))) return res.status(401).json({error:"ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง"});
  req.session.user = {id:row.id, username:row.username};
  res.json({user:req.session.user});
});

app.post("/api/logout", (req,res) => req.session.destroy(()=>res.json({ok:true})));
app.get("/api/me", (req,res) => res.json({user:req.session.user || null}));
app.get("/api/save", requireAuth, (req,res) => {
  const row = db.prepare("SELECT data FROM saves WHERE user_id=?").get(req.session.user.id);
  res.json({save:row ? JSON.parse(row.data) : defaultSave()});
});

app.post("/api/summon", requireAuth, (req,res) => {
 const id=req.session.user.id;
 const row=db.prepare("SELECT data FROM saves WHERE user_id=?").get(id);
 const s=JSON.parse(row.data);
 if(s.gems<10) return res.status(400).json({error:"เพชรไม่เพียงพอ ต้องใช้ 10 เพชร"});
 s.gems-=10; s.pity=(s.pity||0)+1;
 const r=Math.random();
 let rarity = s.pity>=40 ? "UR" : r<0.02 ? "UR" : r<0.10 ? "SSR" : r<0.35 ? "SR" : "R";
 let pool=CHARACTER_POOL.filter(x=>x.rarity===rarity);
 const template=pool[Math.floor(Math.random()*pool.length)];
 const hero=createHunterInstance(template);
 s.hunters.push(hero);
 if(rarity==="UR" || rarity==="SSR") s.pity=0;
 db.prepare("UPDATE saves SET data=?,updated_at=CURRENT_TIMESTAMP WHERE user_id=?").run(JSON.stringify(s),id);
 res.json({hero,save:s});
});

// ==========================================
// 3. ระบบจำลองการต่อสู้ในดันเจี้ยน (คำนวณสกิล / ดาเมจ / ฮีล / พาสซีพ)
// ==========================================
function simulateDungeonBattle(userHunters, floor) {
  // เลือกตัวละครลงทีมสูงสุด 4 ตัว
  const team = userHunters.slice(0, 4).map((h, idx) => {
    const base = h.stats || { hp: 120, atk: 24, def: 12, spd: 12 };
    const lvScale = 1 + ((h.level || 1) - 1) * 0.1;
    const maxHp = Math.round(base.hp * lvScale);
    return {
      instanceId: "ally_" + idx,
      side: "ally",
      charId: h.charId || "default",
      name: h.name,
      rarity: h.rarity,
      role: h.role,
      maxHp,
      currentHp: maxHp,
      shield: h.charId === "kim_sangshik" ? 30 : 0,
      atk: Math.round(base.atk * lvScale),
      def: Math.round(base.def * lvScale),
      spd: base.spd,
      passive: h.passive || { name: "Basic", desc: "" },
      skills: h.skills && h.skills.length ? h.skills : CLASS_SKILLS["นักรบ"].slice(0, 2),
      passiveUsed: false
    };
  });

  // สร้างมอนสเตอร์ในชั้นดันเจี้ยน (1-2 ตัว + บอสประจำชั้น)
  const scale = 1 + (floor - 1) * 0.22;
  const enemies = [
    {
      instanceId: "enemy_0",
      side: "enemy",
      charId: "gate_mob",
      name: `อสูรเฝ้าเกต ชั้น ${floor}`,
      rarity: "R",
      role: "นักรบ",
      maxHp: Math.round(130 * scale),
      currentHp: Math.round(130 * scale),
      shield: 0,
      atk: Math.round(22 * scale),
      def: Math.round(10 * scale),
      spd: 11,
      skills: [CLASS_SKILLS["นักรบ"][0]]
    },
    {
      instanceId: "enemy_1",
      side: "enemy",
      charId: "gate_boss",
      name: floor % 5 === 0 ? `บอสเรดแรงก์สูง ชั้น ${floor}` : `อัศวินผู้พิทักษ์ ชั้น ${floor}`,
      rarity: floor % 5 === 0 ? "SSR" : "SR",
      role: "นักรบ",
      maxHp: Math.round(210 * scale),
      currentHp: Math.round(210 * scale),
      shield: 0,
      atk: Math.round(30 * scale),
      def: Math.round(15 * scale),
      spd: 14,
      skills: [CLASS_SKILLS["นักรบ"][1], CLASS_SKILLS["จอมเวท"][0]]
    }
  ];

  // พาสซีพเริ่มเกม: ซอง จินอู (+15% ATK ทีม), อันทเรส (-20% DEF ศัตรู)
  if (team.some(a => a.charId === "sung_jinwoo")) {
    team.forEach(a => a.atk = Math.round(a.atk * 1.15));
  }
  if (team.some(a => a.charId === "antares")) {
    enemies.forEach(e => e.def = Math.round(e.def * 0.80));
  }

  const events = [];
  let turn = 0;

  while (turn < 15 && team.some(a => a.currentHp > 0) && enemies.some(e => e.currentHp > 0)) {
    turn++;
    // พาสซีพ มิน บยองกู UR: ฮีลทั้งทีม 25 หน่วยทุกเทิร์น
    team.forEach(a => {
      if (a.currentHp > 0 && a.charId === "min_byunggu_ur") {
        team.filter(x => x.currentHp > 0).forEach(ally => {
          ally.currentHp = Math.min(ally.maxHp, ally.currentHp + 25);
          events.push({
            type: "heal",
            attackerId: a.instanceId,
            targetId: ally.instanceId,
            skillName: "Sanctuary of Light (Passive)",
            amount: 25,
            targetHp: ally.currentHp,
            targetMaxHp: ally.maxHp,
            targetShield: ally.shield,
            log: `[พาสซีพ] ${a.name} ฟื้นฟู ${ally.name} +25 HP (เหลือ ${ally.currentHp}/${ally.maxHp})`
          });
        });
      }
    });

    const allUnits = [...team, ...enemies].filter(u => u.currentHp > 0).sort((a, b) => b.spd - a.spd);

    for (const actor of allUnits) {
      if (actor.currentHp <= 0) continue;
      const allies = actor.side === "ally" ? team.filter(u => u.currentHp > 0) : enemies.filter(u => u.currentHp > 0);
      const foes = actor.side === "ally" ? enemies.filter(u => u.currentHp > 0) : team.filter(u => u.currentHp > 0);
      if (!foes.length) break;

      const skill = actor.skills[Math.floor(Math.random() * actor.skills.length)];

      // --- สกิลฮีล / มอบโล่ ---
      if (skill.type.startsWith("heal") || skill.type === "shield_all" || skill.type === "shield") {
        let healTargets = [];
        if (skill.type === "heal_all" || skill.type === "shield_all") healTargets = allies;
        else if (skill.type === "shield") healTargets = [actor];
        else {
          const lowest = [...allies].sort((a, b) => (a.currentHp / a.maxHp) - (b.currentHp / b.maxHp))[0];
          healTargets = [lowest];
        }

        healTargets.forEach(t => {
          if (skill.type.includes("shield")) {
            const shieldAdd = Math.round((skill.type === "shield" ? actor.maxHp : actor.atk) * skill.mult);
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
              log: `${actor.name} ใช้ ${skill.name} เพิ่มเกราะให้ ${t.name} +${shieldAdd} (HP: ${t.currentHp}/${t.maxHp})`
            });
          } else {
            let healMult = skill.mult;
            if (actor.charId === "lee_joohee") healMult *= 1.25;
            if (actor.charId === "d_rank_healer" && t.currentHp < t.maxHp * 0.4) healMult *= 1.20;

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
              log: `${actor.name} ใช้ ${skill.name} ฮีล ${t.name} +${healAmt} HP (เหลือ ${t.currentHp}/${t.maxHp})`
            });

            // พาสซีพ มิน บยองกู: ฮีลตัวเอง 25%
            if (actor.charId === "min_byunggu" && actor.instanceId !== t.instanceId) {
              const selfHeal = Math.round(healAmt * 0.25);
              actor.currentHp = Math.min(actor.maxHp, actor.currentHp + selfHeal);
              events.push({
                type: "heal",
                attackerId: actor.instanceId,
                targetId: actor.instanceId,
                skillName: "Saint's Grace (Passive)",
                amount: selfHeal,
                targetHp: actor.currentHp,
                targetMaxHp: actor.maxHp,
                targetShield: actor.shield,
                log: `[พาสซีพ] ${actor.name} ฟื้นฟูตนเอง +${selfHeal} HP (เหลือ ${actor.currentHp}/${actor.maxHp})`
              });
            }
          }
        });
        continue;
      }

      // --- สกิลโจมตี ---
      const hitTargets = skill.type === "aoe" ? foes : [foes[Math.floor(Math.random() * foes.length)]];
      hitTargets.forEach(target => {
        if (target.currentHp <= 0) return;

        let atkStat = skill.type === "def_dmg" ? actor.def : actor.atk;
        if (skill.type === "buff_atk") actor.atk = Math.round(actor.atk * 1.30);
        if (skill.type === "debuff_dmg") target.def = Math.round(target.def * 0.70);

        let mult = skill.mult;
        if (actor.charId === "shadow_infantry" && actor.currentHp < actor.maxHp * 0.5) mult *= 1.20;
        if (actor.charId === "hwang_dongsuk" && target.currentHp < target.maxHp) mult *= 1.20;
        if (actor.charId === "igris" && target.currentHp < target.maxHp * 0.5) mult *= 1.35;

        let critChance = 0.15 + (skill.critBonus || 0) + (actor.charId === "goblin_scout" ? 0.15 : 0);
        const isCrit = Math.random() < critChance;

        let effectiveDef = target.def;
        if (actor.charId === "cha_haein" && isCrit) effectiveDef *= 0.75;

        let rawDmg = (atkStat * mult) - (effectiveDef * 0.45);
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
          log: `${actor.name} ใช้ ${skill.name} ใส่ ${target.name} -${finalDmg}${isCrit ? " (CRIT!)" : ""} (เหลือ ${target.currentHp}/${target.maxHp})`
        });

        // ดูดเลือด (Lifesteal / Beru / Sung Jinwoo)
        if (skill.type === "lifesteal" || actor.charId === "beru" || actor.charId === "sung_jinwoo") {
          const drainRate = skill.type === "lifesteal" ? 0.30 : actor.charId === "beru" ? 0.20 : 0.15;
          const drainAmt = Math.max(1, Math.round(finalDmg * drainRate));
          actor.currentHp = Math.min(actor.maxHp, actor.currentHp + drainAmt);
          events.push({
            type: "heal",
            attackerId: actor.instanceId,
            targetId: actor.instanceId,
            skillName: "ดูดกลืนพลัง",
            amount: drainAmt,
            targetHp: actor.currentHp,
            targetMaxHp: actor.maxHp,
            targetShield: actor.shield,
            log: `${actor.name} ดูดเลือด +${drainAmt} HP (เหลือ ${actor.currentHp}/${actor.maxHp})`
          });
        }

        // สะท้อนดาเมจ (แทงค์)
        if (target.charId === "tank_bear" && finalDmg > 0) {
          const refDmg = Math.max(1, Math.round(finalDmg * 0.20));
          actor.currentHp = Math.max(0, actor.currentHp - refDmg);
          events.push({
            type: "damage",
            attackerId: target.instanceId,
            targetId: actor.instanceId,
            skillName: "Unbreakable Hide (สะท้อน)",
            amount: refDmg,
            isCrit: false,
            targetHp: actor.currentHp,
            targetMaxHp: actor.maxHp,
            targetShield: actor.shield,
            log: `[พาสซีพ] ${target.name} สะท้อนดาเมจใส่ ${actor.name} -${refDmg} (เหลือ ${actor.currentHp}/${actor.maxHp})`
          });
        }
      });
    }
  }

  const win = enemies.every(e => e.currentHp <= 0);
  return {
    win,
    initialAllies: team.map(a => ({ instanceId: a.instanceId, name: a.name, rarity: a.rarity, role: a.role, maxHp: a.maxHp, shield: a.shield })),
    initialEnemies: enemies.map(e => ({ instanceId: e.instanceId, name: e.name, rarity: e.rarity, role: e.role, maxHp: e.maxHp, shield: e.shield })),
    events
  };
}

app.post("/api/dungeon/clear", requireAuth, (req,res) => {
 const id=req.session.user.id;
 const row=db.prepare("SELECT data FROM saves WHERE user_id=?").get(id);
 const s=JSON.parse(row.data);
 const floor=Math.max(1,Math.min(100,Number(s.floor)||1));

 const battle = simulateDungeonBattle(s.hunters, floor);
 let reward = { gold: 0, exp: 0, gems: 0 };

 if (battle.win) {
   reward = { gold: 100 + floor * 25, exp: 20 + floor * 8, gems: floor % 5 === 0 ? 5 : 2 };
   s.gold += reward.gold;
   s.gems += reward.gems;
   s.exp += reward.exp;
   while (s.exp >= s.level * 100) {
     s.exp -= s.level * 100;
     s.level++;
     s.hunters.forEach(h => { h.level = (h.level || 1) + 1; });
     s.rank = s.level >= 30 ? "S" : s.level >= 20 ? "A" : s.level >= 12 ? "B" : s.level >= 6 ? "C" : s.level >= 3 ? "D" : "E";
   }
   s.floor = Math.min(100, floor + 1);
   db.prepare("UPDATE saves SET data=?,updated_at=CURRENT_TIMESTAMP WHERE user_id=?").run(JSON.stringify(s), id);
 }

 res.json({ win: battle.win, battle, reward, save: s });
});

app.get("*",(req,res)=>res.sendFile(path.join(__dirname,"public","index.html")));
server.listen(PORT,()=>console.log(`SHADOW HUNTER running on http://localhost:${PORT}`));
