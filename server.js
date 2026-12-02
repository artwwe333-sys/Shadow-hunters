const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const session = require("express-session");
const SQLiteStore = require("connect-sqlite3")(session);
const bcrypt = require("bcryptjs");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const Database = require("better-sqlite3");
const path = require("path");
const fs = require("fs");
const crypto = require("crypto");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = Number(process.env.PORT || 3000);
const SESSION_SECRET =
  process.env.SESSION_SECRET || "shadow-hunter-dev-secret-change-in-production";

fs.mkdirSync(path.join(__dirname, "data"), { recursive: true });
const db = new Database(path.join(__dirname, "data", "game.sqlite"));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS saves (
    user_id INTEGER PRIMARY KEY,
    data TEXT NOT NULL,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS guilds (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT UNIQUE NOT NULL,
    leader_id INTEGER NOT NULL,
    level INTEGER DEFAULT 1,
    exp INTEGER DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS guild_members (
    user_id INTEGER PRIMARY KEY,
    guild_id INTEGER NOT NULL,
    role TEXT DEFAULT 'MEMBER'
  );
`);

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

const VALID_CLASSES = ["นักรบ", "นักฆ่า", "แทงก์", "จอมเวท", "ฮีลเลอร์"];

const CLASS_BASE_STATS = {
  นักรบ: { hp: 230, atk: 46, def: 28, spd: 15, theme: "jinwoo" },
  นักฆ่า: { hp: 190, atk: 56, def: 20, spd: 22, theme: "jinwoo" },
  แทงก์: { hp: 310, atk: 36, def: 40, spd: 12, theme: "igris" },
  จอมเวท: { hp: 185, atk: 60, def: 18, spd: 16, theme: "dragon" },
  ฮีลเลอร์: { hp: 225, atk: 42, def: 26, spd: 17, theme: "healer_ur" }
};

const CLASS_TIERS = [
  { tier: 1, title: "ขั้นที่ 1 · ผู้ปลุกพลัง (Awakened)", reqLv: 1, costGold: 0, costShard: 0, costCore: 0, mult: 1.0 },
  { tier: 2, title: "ขั้นที่ 2 · อัศวินเงา (Shadow Knight)", reqLv: 5, costGold: 1200, costShard: 3, costCore: 1, mult: 1.25 },
  { tier: 3, title: "ขั้นที่ 3 · จอมทัพเงา (Shadow Marshal)", reqLv: 12, costGold: 3000, costShard: 6, costCore: 2, mult: 1.55 },
  { tier: 4, title: "ขั้นที่ 4 · ราชันเงา (Shadow Monarch)", reqLv: 20, costGold: 6500, costShard: 10, costCore: 4, mult: 1.9 }
];

const SECRET_CLASSES = {
  นักรบ: {
    id: "secret_blood_sovereign",
    name: "จอมทัพราชันโลหิต (Blood Sovereign)",
    reqLv: 15,
    costGold: 4500,
    costShard: 12,
    costCore: 5,
    statMult: 1.45,
    theme: "igris",
    condText: "เคลียร์เกต >= 8 ครั้ง · เลเวล >= 15 · 4,500G · เศษเงา 12 · แกนผลึก 5",
    checkReq(s) {
      return (s.gatesCleared || 0) >= 8;
    }
  },
  นักฆ่า: {
    id: "secret_shadow_sovereign",
    name: "ราชันแห่งเงามืด (Shadow Sovereign)",
    reqLv: 15,
    costGold: 4500,
    costShard: 12,
    costCore: 5,
    statMult: 1.45,
    theme: "jinwoo",
    condText: "มีสกิลตัวเราในคลัง >= 6 ชิ้น · เลเวล >= 15 · 4,500G · เศษเงา 12 · แกนผลึก 5",
    checkReq(s) {
      return (s.skillInventory || []).length >= 6;
    }
  },
  แทงก์: {
    id: "secret_immortal_aegis",
    name: "ปราการเหล็กนิรันดร์ (Immortal Aegis)",
    reqLv: 15,
    costGold: 4500,
    costShard: 12,
    costCore: 5,
    statMult: 1.45,
    theme: "igris",
    condText: "ไต่หอคอยถึงชั้นที่ >= 15 · เลเวล >= 15 · 4,500G · เศษเงา 12 · แกนผลึก 5",
    checkReq(s) {
      return (s.towerFloor || 1) >= 15;
    }
  },
  จอมเวท: {
    id: "secret_abyss_archmage",
    name: "มหาจอมเวทมิติมืด (Abyss Archmage)",
    reqLv: 15,
    costGold: 4500,
    costShard: 12,
    costCore: 5,
    statMult: 1.45,
    theme: "dragon",
    condText: "ชนะ Arena PvP >= 6 ครั้ง · เลเวล >= 15 · 4,500G · เศษเงา 12 · แกนผลึก 5",
    checkReq(s) {
      return (s.arenaWins || 0) >= 6;
    }
  },
  ฮีลเลอร์: {
    id: "secret_seraphic_monarch",
    name: "นักบุญราชันแสงศักดิ์สิทธิ์ (Seraphic Monarch)",
    reqLv: 15,
    costGold: 4500,
    costShard: 12,
    costCore: 5,
    statMult: 1.45,
    theme: "healer_ur",
    condText: "เคลียร์สตอรี่ >= 4 บท · เลเวล >= 15 · 4,500G · เศษเงา 12 · แกนผลึก 5",
    checkReq(s) {
      return (s.storyCleared || 0) >= 4;
    }
  }
};

const CLASS_SKILLS = {
  นักรบ: [
    { name: "Slash Strike", type: "single", mult: 1.28, desc: "ฟันเป้าหมายเดี่ยว 128% ATK" },
    { name: "Battle Roar", type: "buff_atk", mult: 1.25, desc: "คำรามเพิ่ม ATK ตัวเอง 25%" },
    { name: "Earth Shatter", type: "aoe", mult: 0.92, desc: "โจมตีศัตรูทั้งหมด 92% ATK" }
  ],
  นักฆ่า: [
    { name: "Shadow Dagger", type: "single", mult: 1.35, critBonus: 0.2, desc: "แทงเร็วแรง คริสูง 135% ATK" },
    { name: "Vitality Drain", type: "lifesteal", mult: 1.25, desc: "โจมตีและดูดเลือด 30% ของดาเมจ" },
    { name: "Phantom Flurry", type: "aoe", mult: 0.95, desc: "โจมตีหมู่ 95% ATK" }
  ],
  แทงก์: [
    { name: "Iron Bastion", type: "shield", mult: 0.3, desc: "สร้างโล่ป้องกันให้ตัวเอง 30% ของ Max HP" },
    { name: "Aegis Slam", type: "def_dmg", mult: 1.65, desc: "โจมตีตามค่า DEF 165%" },
    { name: "Taunt Crush", type: "debuff_dmg", mult: 1.15, desc: "ลด DEF เป้าหมาย 25% และโจมตี 115% ATK" }
  ],
  จอมเวท: [
    { name: "Arcane Bolt", type: "single", mult: 1.4, desc: "ยิงเวทใส่เป้าหมายเดี่ยว 140% ATK" },
    { name: "Abyss Meteor", type: "aoe", mult: 1.05, desc: "เรียกอุกกาบาตโจมตีหมู่ 105% ATK" },
    { name: "Mana Nova", type: "aoe", mult: 1.15, desc: "ระเบิดมานาใส่ศัตรูทั้งหมด 115% ATK" }
  ],
  ฮีลเลอร์: [
    { name: "Sacred Mend", type: "heal_low", mult: 1.35, desc: "ฟื้นฟู HP ให้พันธมิตรที่เลือดน้อยที่สุด 135% ATK" },
    { name: "Divine Blessing", type: "heal_all", mult: 0.92, desc: "ฟื้นฟู HP ทั้งทีม 92% ATK" },
    { name: "Aegis Ward", type: "shield_all", mult: 0.85, desc: "สร้างโล่ให้พันธมิตรทั้งหมด 85% ATK" }
  ]
};

const PLAYER_SKILL_POOL = [
  { tplId: "ps_r_1", rarity: "R", name: "Shadow Pulse", type: "single", mult: 1.3, desc: "ปล่อยคลื่นเงาโจมตีเดี่ยว 130% ATK" },
  { tplId: "ps_r_2", rarity: "R", name: "Quick Guard", type: "shield", mult: 0.24, desc: "สร้างโล่ให้ตัวเอง 24% Max HP" },
  { tplId: "ps_r_3", rarity: "R", name: "Minor Mend", type: "heal_low", mult: 1.25, desc: "ฮีลพันธมิตรเลือดน้อยสุด 125% ATK" },
  { tplId: "ps_sr_1", rarity: "SR", name: "Dagger Rush", type: "lifesteal", mult: 1.45, desc: "พุ่งโจมตี 145% ATK และดูดเลือด 30%" },
  { tplId: "ps_sr_2", rarity: "SR", name: "Monarch Rally", type: "heal_all", mult: 1.05, desc: "ฟื้นฟู HP ให้ทีมทั้งหมด 105% ATK" },
  { tplId: "ps_sr_3", rarity: "SR", name: "Void Cleave", type: "aoe", mult: 1.12, desc: "ฟาดคลื่นเงาโจมตีหมู่ 112% ATK" },
  { tplId: "ps_ssr_1", rarity: "SSR", name: "Ruler's Judgment", type: "aoe", mult: 1.32, desc: "พลังอำนาจผู้ปกครองโจมตีหมู่ 132% ATK" },
  { tplId: "ps_ssr_2", rarity: "SSR", name: "Sovereign Aegis", type: "shield_all", mult: 1.15, desc: "สร้างโล่ให้ทั้งทีม 115% ATK" },
  { tplId: "ps_ur_1", rarity: "UR", name: "Monarch's Domain", type: "aoe", mult: 1.6, critBonus: 0.25, desc: "อาณาจักรราชันเงา โจมตีหมู่ 160% ATK (+25% คริ)" },
  { tplId: "ps_ur_2", rarity: "UR", name: "Arise Rebirth", type: "heal_all", mult: 1.45, desc: "ฟื้นฟู HP ทั้งทีมอย่างมหาศาล 145% ATK" }
];

const CHARACTER_POOL = [
  { charId: "e_rank_hunter", name: "ฮันเตอร์แรงก์ E", rarity: "R", role: "นักรบ", theme: "hunter_e", stats: { hp: 135, atk: 25, def: 15, spd: 12 }, passive: { name: "Survival Instinct", desc: "ลดดาเมจที่ได้รับครั้งแรก 35%" } },
  { charId: "d_rank_healer", name: "ฮีลเลอร์แรงก์ D", rarity: "R", role: "ฮีลเลอร์", theme: "healer", stats: { hp: 125, atk: 24, def: 13, spd: 13 }, passive: { name: "First Aid", desc: "ฮีลแรงขึ้น 20% เมื่อเป้าหมาย HP ต่ำกว่า 40%" } },
  { charId: "goblin_scout", name: "ก๊อบลินสอดแนม", rarity: "R", role: "นักฆ่า", theme: "goblin", stats: { hp: 115, atk: 28, def: 11, spd: 18 }, passive: { name: "Ambush", desc: "เพิ่มโอกาสคริติคอล +15%" } },
  { charId: "tank_bear", name: "หมีเกราะหิน", rarity: "R", role: "แทงก์", theme: "bear", stats: { hp: 170, atk: 22, def: 22, spd: 9 }, passive: { name: "Unbreakable Hide", desc: "สะท้อนดาเมจกลับ 20% เมื่อถูกโจมตี" } },
  { charId: "kim_sangshik", name: "คิม ซังชิก", rarity: "SR", role: "แทงก์", theme: "hunter_e", stats: { hp: 195, atk: 34, def: 28, spd: 12 }, passive: { name: "Veteran Shield", desc: "เริ่มการต่อสู้พร้อมโล่ 35 หน่วย" } },
  { charId: "lee_joohee", name: "อี จูฮี", rarity: "SR", role: "ฮีลเลอร์", theme: "healer", stats: { hp: 165, atk: 36, def: 19, spd: 15 }, passive: { name: "Gentle Cure", desc: "เพิ่มพลังฮีลพื้นฐาน +25%" } },
  { charId: "shadow_infantry", name: "ทหารเงาพลเดินเท้า", rarity: "SR", role: "นักฆ่า", theme: "shadow", stats: { hp: 160, atk: 42, def: 17, spd: 19 }, passive: { name: "Shadow Loyalty", desc: "เพิ่มดาเมจ +20% เมื่อ HP ต่ำกว่า 50%" } },
  { charId: "hwang_dongsuk", name: "ฮวัง ดงซอก", rarity: "SR", role: "นักรบ", theme: "brute", stats: { hp: 210, atk: 44, def: 25, spd: 13 }, passive: { name: "Brute Force", desc: "โจมตีแรงขึ้น 20% ใส่เป้าหมายที่ HP ไม่เต็ม" } },
  { charId: "cha_haein", name: "ชา แฮอิน", rarity: "SSR", role: "นักฆ่า", theme: "cha", stats: { hp: 235, atk: 64, def: 28, spd: 24 }, passive: { name: "Sword Dance", desc: "เมื่อติดคริติคอล จะลด DEF เป้าหมายลง 25%" } },
  { charId: "igris", name: "เบลด อิกริส", rarity: "SSR", role: "นักรบ", theme: "igris", stats: { hp: 260, atk: 60, def: 34, spd: 20 }, passive: { name: "Crimson Oath", desc: "เพิ่มดาเมจ +35% ใส่ศัตรูที่ HP ต่ำกว่า 50%" } },
  { charId: "min_byunggu", name: "มิน บยองกู", rarity: "SSR", role: "ฮีลเลอร์", theme: "healer", stats: { hp: 230, atk: 54, def: 27, spd: 18 }, passive: { name: "Saint's Grace", desc: "ทุกครั้งที่ฮีลพวกพ้อง จะฟื้นฟู HP ตัวเอง 25% ของยอดฮีล" } },
  { charId: "shadow_knight", name: "อัศวินเงาชั้นสูง", rarity: "SSR", role: "แทงก์", theme: "shadow", stats: { hp: 300, atk: 50, def: 42, spd: 14 }, passive: { name: "Abyssal Armor", desc: "ลดดาเมจกายภาพที่ได้รับลง 15%" } },
  { charId: "sung_jinwoo_awakened", name: "ซอง จินอู (ผู้ถูกเลือก)", rarity: "UR", role: "นักฆ่า", theme: "jinwoo", stats: { hp: 330, atk: 88, def: 40, spd: 26 }, passive: { name: "Monarch's Fang", desc: "ดูดเลือด 15% ของดาเมจที่ทำได้ทุกการโจมตี" } },
  { charId: "beru", name: "เบรู (ราชามด)", rarity: "UR", role: "นักฆ่า", theme: "beru", stats: { hp: 320, atk: 92, def: 38, spd: 28 }, passive: { name: "Predator Instinct", desc: "ดูดเลือด 20% และโจมตีรวดเร็วต่อเนื่อง" } },
  { charId: "min_byunggu_ur", name: "มิน บยองกู (นักบุญสูงสุด)", rarity: "UR", role: "ฮีลเลอร์", theme: "healer_ur", stats: { hp: 310, atk: 78, def: 38, spd: 21 }, passive: { name: "Sanctuary of Light", desc: "ฟื้นฟู HP พันธมิตรทั้งหมดทุกต้นเทิร์น +28 HP" } },
  { charId: "secret_jinwoo_monarch", name: "ซอง จินอู · ราชันแห่งความตาย", rarity: "SECRET", role: "นักฆ่า", theme: "jinwoo", stats: { hp: 410, atk: 118, def: 52, spd: 32 }, passive: { name: "Sovereign of Death", desc: "คริแรงขึ้น +20% คริทวีคูณ 1.7x และดูดเลือด 25%" } },
  { charId: "secret_bellion", name: "เบลเลียน · จอมทัพปีกเงิน", rarity: "SECRET", role: "นักรบ", theme: "igris", stats: { hp: 430, atk: 112, def: 56, spd: 28 }, passive: { name: "Marshal's Wings", desc: "ลดดาเมจที่ได้รับ 20% และดูดเลือด 20%" } },
  { charId: "secret_architect", name: "สถาปนิกแห่งวิหารคาร์เทนอน", rarity: "SECRET", role: "จอมเวท", theme: "shadow", stats: { hp: 380, atk: 122, def: 46, spd: 27 }, passive: { name: "Law of the System", desc: "ลด DEF ศัตรูทั้งหมดในสนามลง 22% ตั้งแต่เริ่มฉาก" } },
  { charId: "antares", name: "อันทาเรส · ราชามังกรแห่งการทำลายล้าง", rarity: "UR", role: "จอมเวท", theme: "dragon", stats: { hp: 370, atk: 105, def: 44, spd: 24 }, passive: { name: "Breath of Destruction", desc: "เผาผลาญแนวหน้าศัตรู ลด DEF เป้าหมาย 22%" } }
];

const EQUIP_TEMPLATES = [
  { tplId: "eq_r_w1", slot: "weapon", rarity: "R", name: "ดาบเหล็กกล้าฮันเตอร์", stats: { atk: 16, def: 0, hp: 10 } },
  { tplId: "eq_r_a1", slot: "armor", rarity: "R", name: "เสื้อเกราะหนังอสูร", stats: { atk: 0, def: 15, hp: 45 } },
  { tplId: "eq_r_c1", slot: "accessory", rarity: "R", name: "แหวนผลึกมานาขั้นต้น", stats: { atk: 8, def: 6, hp: 25 } },
  { tplId: "eq_sr_w1", slot: "weapon", rarity: "SR", name: "มีดสั้นเงาคมกริบ", stats: { atk: 32, def: 4, hp: 20 } },
  { tplId: "eq_sr_a1", slot: "armor", rarity: "SR", name: "เกราะโลหะดำเกต B", stats: { atk: 4, def: 28, hp: 90 } },
  { tplId: "eq_sr_c1", slot: "accessory", rarity: "SR", name: "จี้หินวิญญาณนักล่า", stats: { atk: 16, def: 12, hp: 55 } },
  { tplId: "eq_ssr_w1", slot: "weapon", rarity: "SSR", name: "ดาบอัศวินโลหิตอิกริส", stats: { atk: 58, def: 8, hp: 45 } },
  { tplId: "eq_ssr_a1", slot: "armor", rarity: "SSR", name: "เกราะราชันเงาระดับสูง", stats: { atk: 10, def: 48, hp: 165 } },
  { tplId: "eq_ssr_c1", slot: "accessory", rarity: "SSR", name: "ต่างหูราชันแห่งเงา", stats: { atk: 30, def: 22, hp: 100 } },
  { tplId: "eq_ur_w1", slot: "weapon", rarity: "UR", name: "กริชแห่งราชันผู้พิชิต", stats: { atk: 96, def: 16, hp: 90 } },
  { tplId: "eq_ur_a1", slot: "armor", rarity: "UR", name: "เกราะมังกรเพลิงนิรันดร์", stats: { atk: 18, def: 80, hp: 280 } },
  { tplId: "eq_ur_c1", slot: "accessory", rarity: "UR", name: "ตราประทับราชันเงาแท้จริง", stats: { atk: 52, def: 40, hp: 180 } }
];

const POTION_CATALOG = [
  { itemId: "potion_exp_sm", name: "โพชั่นเลเวลเล็ก", lvGain: 1, desc: "เพิ่มเลเวลฮันเตอร์ +1 ทันที" },
  { itemId: "potion_exp_lg", name: "โพชั่นเลเวลใหญ่", lvGain: 3, desc: "เพิ่มเลเวลฮันเตอร์ +3 ทันที" }
];

const MATERIAL_CATALOG = [
  { itemId: "mat_shadow_shard", name: "เศษเงาบริสุทธิ์", goldValue: 120, desc: "ใช้ตีบวกอุปกรณ์ พัฒนาคลาส หรือแปรรูปเป็น 120 Gold" },
  { itemId: "mat_mana_core", name: "แกนผลึกมานา", goldValue: 260, desc: "ใช้กันแตกตีบวก +6 ขึ้นไป พัฒนาคลาส หรือแปรรูปเป็น 260 Gold" }
];

const RARITY_SELL_GOLD = { R: 85, SR: 210, SSR: 520, UR: 1150, SECRET: 2500 };
const EQUIP_SELL_GOLD = { R: 75, SR: 190, SSR: 480, UR: 1100 };
const SKILL_SELL_GOLD = { R: 65, SR: 175, SSR: 450, UR: 1050 };
const RARITY_ORDER = { R: 1, SR: 2, SSR: 3, UR: 4, SECRET: 5 };

const GATE_TIERS = [
  { rank: "E", title: "E-Rank Gate #1", subtitle: "ถ้ำอสูรเริ่มต้นระดับต้น", danger: "NORMAL-HARD", mult: 1.0, recPower: 170, goldBase: 140, expBase: 35, gemBase: 6 },
  { rank: "E", title: "E-Rank Gate #2", subtitle: "เหมืองร้างที่มีฝูงก๊อบลิน", danger: "HARD", mult: 1.25, recPower: 220, goldBase: 180, expBase: 45, gemBase: 8 },
  { rank: "D", title: "D-Rank Gate #1", subtitle: "ซากวิหารโบราณชื้นแฉะ", danger: "HARD", mult: 1.55, recPower: 280, goldBase: 230, expBase: 58, gemBase: 10 },
  { rank: "D", title: "D-Rank Gate #2", subtitle: "ป่าอสูรเงาพราย", danger: "VERY HARD", mult: 1.9, recPower: 350, goldBase: 290, expBase: 72, gemBase: 12 },
  { rank: "C", title: "C-Rank Gate #1", subtitle: "สุสานนักรบต้องคำสาป", danger: "VERY HARD", mult: 2.35, recPower: 440, goldBase: 360, expBase: 88, gemBase: 15 },
  { rank: "C", title: "C-Rank Gate #2", subtitle: "หุบเขาหินผาคำราม", danger: "LETHAL", mult: 2.85, recPower: 550, goldBase: 440, expBase: 105, gemBase: 18 },
  { rank: "B", title: "B-Rank Gate #1", subtitle: "ป้อมปราการอสูรเกราะเหล็ก", danger: "LETHAL", mult: 3.45, recPower: 680, goldBase: 540, expBase: 125, gemBase: 22 },
  { rank: "B", title: "B-Rank Gate #2", subtitle: "ทุ่งหมอกโลหิตไร้แสง", danger: "EXTREME", mult: 4.15, recPower: 830, goldBase: 650, expBase: 150, gemBase: 26 },
  { rank: "A", title: "A-Rank Gate #1", subtitle: "นครร้างแห่งอสูรชั้นสูง", danger: "EXTREME", mult: 5.0, recPower: 1020, goldBase: 790, expBase: 180, gemBase: 32 },
  { rank: "A", title: "A-Rank Gate #2", subtitle: "หอคอยผลึกทมิฬ", danger: "NIGHTMARE", mult: 6.0, recPower: 1250, goldBase: 950, expBase: 215, gemBase: 38 },
  { rank: "S", title: "S-Rank Gate #1", subtitle: "เกาะเชจู · รังราชามด", danger: "NIGHTMARE", mult: 7.2, recPower: 1520, goldBase: 1150, expBase: 255, gemBase: 46 },
  { rank: "S", title: "S-Rank Gate #2", subtitle: "รอยแยกมิติแห่งราชัน", danger: "ABYSSAL", mult: 8.6, recPower: 1850, goldBase: 1400, expBase: 300, gemBase: 55 },
  { rank: "SS", title: "SS-Rank Gate #1", subtitle: "บัลลังก์เงาแห่งความตาย", danger: "MONARCH", mult: 10.2, recPower: 2250, goldBase: 1700, expBase: 350, gemBase: 65 },
  { rank: "SSS", title: "SSS-Rank Gate #1", subtitle: "จุดสิ้นสุดแห่งมิติมังกร", danger: "TRUE MONARCH", mult: 12.2, recPower: 2750, goldBase: 2100, expBase: 420, gemBase: 80 }
];

const STORY_CHAPTERS = [
  { chapter: "บทที่ 1", title: "วิหารคู่ขนานคาร์เทนอน", subtitle: "เผชิญหน้ารูปปั้นเทพผู้พิพากษาครั้งแรก", danger: "STORY · PERMADEATH", mult: 1.35, recPower: 220, enemyLabel: "ผู้พิทักษ์วิหาร", goldBase: 220, expBase: 55, gemBase: 12 },
  { chapter: "บทที่ 2", title: "ดันเจี้ยนลับ & การตื่นของระบบ", subtitle: "ก้าวข้ามขีดจำกัดของฮันเตอร์แรงก์ E", danger: "STORY · PERMADEATH", mult: 2.1, recPower: 400, enemyLabel: "อสูรเงาแห่งระบบ", goldBase: 340, expBase: 85, gemBase: 18 },
  { chapter: "บทที่ 3", title: "บททดสอบเปลี่ยนคลาส · อัศวินโลหิต", subtitle: "ประลองกับเบลด อิกริส ในปราสาทแห่งเงา", danger: "STORY · PERMADEATH", mult: 3.2, recPower: 650, enemyLabel: "กองกำลังอัศวินโลหิต", goldBase: 500, expBase: 120, gemBase: 25 },
  { chapter: "บทที่ 4", title: "ปราสาทอสูรชั้น 100", subtitle: "ท้าทายราชาปีศาจบารันบนยอดหอคอย", danger: "STORY · PERMADEATH", mult: 4.6, recPower: 960, enemyLabel: "อสูรปราสาทชั้นสูง", goldBase: 720, expBase: 165, gemBase: 34 },
  { chapter: "บทที่ 5", title: "การบุกเกาะเชจู", subtitle: "ศึกชี้ชะตากับราชามดเบรู", danger: "STORY · PERMADEATH", mult: 6.5, recPower: 1380, enemyLabel: "ฝูงมดกลายพันธุ์เชจู", goldBase: 1000, expBase: 220, gemBase: 45 },
  { chapter: "บทที่ 6", title: "สงครามราชันแห่งความตาย", subtitle: "เผชิญหน้ามหาอำนาจแห่งมิติมืด", danger: "STORY · FINAL", mult: 9.0, recPower: 1950, enemyLabel: "จอมทัพแห่งความมืด", goldBase: 1450, expBase: 310, gemBase: 60 }
];

const MISSION_TEMPLATES = [
  { id: "m_gate_1", title: "พิชิตเกตครั้งแรก", desc: "เคลียร์เกตให้สำเร็จ 1 ครั้ง", statKey: "gatesCleared", target: 1, rewardGold: 250, rewardGems: 15 },
  { id: "m_gate_5", title: "นักสำรวจเกตมือฉมัง", desc: "เคลียร์เกตให้สำเร็จ 5 ครั้ง", statKey: "gatesCleared", target: 5, rewardGold: 600, rewardGems: 35 },
  { id: "m_story_2", title: "ผู้ดำเนินเรื่องราว", desc: "เคลียร์ด่านสตอรี่ 2 ครั้ง", statKey: "storyCleared", target: 2, rewardGold: 450, rewardGems: 25 },
  { id: "m_summon_10", title: "ผู้เปิดประตูมิติ", desc: "อัญเชิญฮันเตอร์ครบ 10 ครั้ง", statKey: "summonsDone", target: 10, rewardGold: 300, rewardGems: 20 },
  { id: "m_lvup_5", title: "ปั้นกองกำลัง", desc: "อัพเลเวลฮันเตอร์รวม 5 ครั้ง", statKey: "levelUpsDone", target: 5, rewardGold: 350, rewardGems: 20 },
  { id: "m_arena_3", title: "แชมป์สนามประลอง", desc: "ชนะใน Arena PvP 3 ครั้ง", statKey: "arenaWins", target: 3, rewardGold: 500, rewardGems: 30 }
];

const SHOP_ITEMS = [
  { id: "gems_pack_sm", name: "ถุงเพชรเล็ก (+40 Gems)", desc: "รับ 40 Gems ทันที", costGold: 350, gemsAdd: 40 },
  { id: "gems_pack_lg", name: "หีบเพชรใหญ่ (+120 Gems)", desc: "รับ 120 Gems ทันที", costGold: 950, gemsAdd: 120 },
  { id: "daily_reset_ticket", name: "บัตรรีเซ็ตดันเจี้ยนรายวัน (+2 รอบ)", desc: "เพิ่มโควต้าลงดันเจี้ยนรายวันอีก 2 ครั้ง", costGold: 400, dailyRunsAdd: 2 },
  { id: "gear_box_roll", name: "กล่องสุ่มอุปกรณ์ (1 ชิ้น)", desc: "สุ่มรับอาวุธ เกราะ หรือเครื่องประดับ 1 ชิ้น", costGold: 250, freeGearRoll: true }
];

const DAILY_LOGIN_REWARDS = [
  { day: 1, label: "วันที่ 1", gold: 250, gems: 15 },
  { day: 2, label: "วันที่ 2", gold: 400, gems: 25 },
  { day: 3, label: "วันที่ 3", gold: 600, gems: 35 },
  { day: 4, label: "วันที่ 4", gold: 850, gems: 50 },
  { day: 5, label: "วันที่ 5", gold: 1200, gems: 75 }
];

function createHunterInstance(tpl) {
  const roleSkills = CLASS_SKILLS[tpl.role] || CLASS_SKILLS["นักรบ"];
  return {
    id: "h_" + crypto.randomBytes(6).toString("hex"),
    charId: tpl.charId,
    name: tpl.name,
    rarity: tpl.rarity,
    role: tpl.role,
    theme: tpl.theme,
    level: 1,
    stars: 0,
    equipped: { weapon: null, armor: null, accessory: null },
    stats: { ...tpl.stats },
    passive: tpl.passive ? { ...tpl.passive } : null,
    skills: roleSkills.map((s) => ({ ...s }))
  };
}

function createEquipmentInstance(tpl) {
  return {
    id: "eq_" + crypto.randomBytes(6).toString("hex"),
    tplId: tpl.tplId,
    slot: tpl.slot,
    name: tpl.name,
    rarity: tpl.rarity,
    enhance: 0,
    stats: { ...tpl.stats }
  };
}

function createPlayerSkillInstance(tpl) {
  return {
    id: "psk_" + crypto.randomBytes(6).toString("hex"),
    tplId: tpl.tplId,
    name: tpl.name,
    rarity: tpl.rarity,
    type: tpl.type,
    mult: tpl.mult,
    critBonus: tpl.critBonus || 0,
    desc: tpl.desc
  };
}

function rollCharacterSingle(saveObj) {
  saveObj.ssrPity = (Number(saveObj.ssrPity) || 0) + 1;
  saveObj.urPity = (Number(saveObj.urPity) || 0) + 1;

  let rarity = "R";
  if (saveObj.urPity >= 100) {
    rarity = "UR";
  } else if (saveObj.ssrPity >= 50) {
    rarity = "SSR";
  } else {
    const roll = Math.random();
    if (roll < 0.01) rarity = "UR";
    else if (roll < 0.06) rarity = "SSR";
    else if (roll < 0.30) rarity = "SR";
    else rarity = "R";
  }

  if (rarity === "UR") {
    saveObj.urPity = 0;
    saveObj.ssrPity = 0;
  } else if (rarity === "SSR") {
    saveObj.ssrPity = 0;
  }

  const pool = CHARACTER_POOL.filter((c) => c.rarity === rarity);
  const tpl = pool[Math.floor(Math.random() * pool.length)] || CHARACTER_POOL[0];
  return createHunterInstance(tpl);
}

function rollEquipment() {
  const r = Math.random();
  let rarity = "R";
  if (r < 0.05) rarity = "UR";
  else if (r < 0.20) rarity = "SSR";
  else if (r < 0.50) rarity = "SR";
  const pool = EQUIP_TEMPLATES.filter((e) => e.rarity === rarity);
  const tpl = pool[Math.floor(Math.random() * pool.length)] || EQUIP_TEMPLATES[0];
  return createEquipmentInstance(tpl);
}

function rollPlayerSkill() {
  const r = Math.random();
  let rarity = "R";
  if (r < 0.05) rarity = "UR";
  else if (r < 0.20) rarity = "SSR";
  else if (r < 0.50) rarity = "SR";
  const pool = PLAYER_SKILL_POOL.filter((s) => s.rarity === rarity);
  const tpl = pool[Math.floor(Math.random() * pool.length)] || PLAYER_SKILL_POOL[0];
  return createPlayerSkillInstance(tpl);
}

function getEquipScaledStats(eq) {
  const st = eq?.stats || { hp: 0, atk: 0, def: 0 };
  const enh = Math.max(0, Number(eq?.enhance || 0));
  const mult = 1 + enh * 0.14;
  return {
    hp: Math.round(Number(st.hp || 0) * mult),
    atk: Math.round(Number(st.atk || 0) * mult),
    def: Math.round(Number(st.def || 0) * mult)
  };
}

function calcEquipScore(eq) {
  const sc = getEquipScaledStats(eq);
  return sc.hp * 0.4 + sc.atk * 2.5 + sc.def * 1.5;
}

function getEffectiveStats(h, inventory = []) {
  const base = h.stats || { hp: 125, atk: 26, def: 14, spd: 12 };
  const stars = Math.max(0, Number(h.stars || 0));
  const starScale = 1 + stars * 0.12;
  const lvScale = (1 + ((h.level || 1) - 1) * 0.17) * starScale;
  let hp = Math.round(base.hp * lvScale);
  let atk = Math.round(base.atk * lvScale);
  let def = Math.round(base.def * lvScale);
  const spd = base.spd || 12;

  const equippedIds = [h.equipped?.weapon, h.equipped?.armor, h.equipped?.accessory].filter(Boolean);
  for (const eqId of equippedIds) {
    const eq = inventory.find((x) => x.id === eqId);
    if (eq) {
      const sc = getEquipScaledStats(eq);
      hp += sc.hp;
      atk += sc.atk;
      def += sc.def;
    }
  }
  return { hp, atk, def, spd };
}

function calcHunterPower(h, inventory = []) {
  const eff = getEffectiveStats(h, inventory);
  return Math.round(eff.hp * 0.4 + eff.atk * 2.5 + eff.def * 1.5 + eff.spd);
}

function getPlayerEffectiveStats(s) {
  const pClass = VALID_CLASSES.includes(s.playerClass) ? s.playerClass : "นักรบ";
  const base = CLASS_BASE_STATS[pClass] || CLASS_BASE_STATS["นักรบ"];
  const tierObj = CLASS_TIERS.find((t) => t.tier === Number(s.playerClassTier || 1)) || CLASS_TIERS[0];
  const secObj = s.secretClassUnlocked ? SECRET_CLASSES[pClass] : null;
  const secretMult = secObj ? secObj.statMult : 1.0;
  const lvScale = (1 + ((s.level || 1) - 1) * 0.15) * (tierObj.mult || 1) * secretMult;

  let hp = Math.round(base.hp * lvScale);
  let atk = Math.round(base.atk * lvScale);
  let def = Math.round(base.def * lvScale);
  const spd = base.spd || 15;

  const eqIds = [
    s.playerEquipped?.weapon,
    s.playerEquipped?.armor,
    s.playerEquipped?.accessory
  ].filter(Boolean);

  for (const eqId of eqIds) {
    const eq = (s.inventory || []).find((x) => x.id === eqId);
    if (eq) {
      const sc = getEquipScaledStats(eq);
      hp += sc.hp;
      atk += sc.atk;
      def += sc.def;
    }
  }
  return { hp, atk, def, spd };
}

function calcPlayerPower(s) {
  const eff = getPlayerEffectiveStats(s);
  return Math.round(eff.hp * 0.4 + eff.atk * 2.5 + eff.def * 1.5 + eff.spd);
}

function calcTeamPower(s) {
  const pwr = calcPlayerPower(s);
  const squadPwr = (s.team || [])
    .map((id) => (s.hunters || []).find((h) => h.id === id))
    .filter(Boolean)
    .reduce((sum, h) => sum + calcHunterPower(h, s.inventory || []), 0);
  return pwr + squadPwr;
}

function getGateInfo(idx) {
  const safe = Math.max(0, Math.min(GATE_TIERS.length - 1, Number(idx) || 0));
  return { index: safe, ...GATE_TIERS[safe] };
}

function getStoryInfo(idx) {
  const safe = Math.max(0, Math.min(STORY_CHAPTERS.length - 1, Number(idx) || 0));
  return { index: safe, ...STORY_CHAPTERS[safe] };
}

function defaultSave(chosenClass = "") {
  const pClass = VALID_CLASSES.includes(chosenClass) ? chosenClass : "นักรบ";
  const starter = createHunterInstance(CHARACTER_POOL[0]);
  const starterWeapon = createEquipmentInstance(EQUIP_TEMPLATES[0]);
  const starterSkill = createPlayerSkillInstance(PLAYER_SKILL_POOL[0]);
  starter.equipped.weapon = starterWeapon.id;
  starter.power = calcHunterPower(starter, [starterWeapon]);
  return {
    level: 1,
    exp: 0,
    gold: 1100,
    gems: 240,
    rank: "E",
    playerClass: pClass,
    playerClassChosen: VALID_CLASSES.includes(chosenClass),
    playerClassTier: 1,
    secretClassUnlocked: false,
    playerEquipped: { weapon: null, armor: null, accessory: null },
    skillInventory: [starterSkill],
    playerEquippedSkills: [starterSkill.id],
    hunters: [starter],
    team: [starter.id],
    inventory: [starterWeapon],
    potions: {
      potion_exp_sm: 3,
      potion_exp_lg: 1
    },
    materials: {
      mat_shadow_shard: 5,
      mat_mana_core: 2
    },
    gateIndex: 0,
    storyIndex: 0,
    towerFloor: 1,
    deadCount: 0,
    ssrPity: 0,
    urPity: 0,
    autoSellMode: "NONE",
    autoSellEquipMode: "NONE",
    autoSellSkillMode: "NONE",
    arenaWins: 0,
    gatesCleared: 0,
    storyCleared: 0,
    summonsDone: 0,
    levelUpsDone: 0,
    claimedMissions: [],
    dailyDungeonDate: todayKey(),
    dailyDungeonRunsLeft: 3,
    loginClaimDate: null,
    loginStreak: 0
  };
}

function normalizeSave(raw) {
  const base = defaultSave();
  const s = { ...base, ...(raw || {}) };
  if (!Array.isArray(s.inventory)) s.inventory = [];
  if (!Array.isArray(s.skillInventory)) s.skillInventory = [];
  if (!Array.isArray(s.playerEquippedSkills)) s.playerEquippedSkills = [];
  if (!Array.isArray(s.hunters)) s.hunters = [];
  if (!Array.isArray(s.claimedMissions)) s.claimedMissions = [];

  s.inventory = s.inventory.map((eq) => ({
    ...eq,
    enhance: Math.max(0, Math.min(15, Number(eq.enhance || 0)))
  }));

  s.playerClass = VALID_CLASSES.includes(s.playerClass) ? s.playerClass : "นักรบ";
  s.playerClassChosen = Boolean(s.playerClassChosen);
  s.playerClassTier = Math.max(1, Math.min(4, Number(s.playerClassTier || 1)));
  s.secretClassUnlocked = Boolean(s.secretClassUnlocked);
  s.playerEquipped = {
    weapon: s.playerEquipped?.weapon || null,
    armor: s.playerEquipped?.armor || null,
    accessory: s.playerEquipped?.accessory || null
  };

  const validSkillIds = new Set(s.skillInventory.map((x) => x.id));
  s.playerEquippedSkills = [...new Set(s.playerEquippedSkills)].filter((id) => validSkillIds.has(id)).slice(0, 3);

  s.potions = {
    ...base.potions,
    ...(s.potions && typeof s.potions === "object" ? s.potions : {})
  };
  s.materials = {
    ...base.materials,
    ...(s.materials && typeof s.materials === "object" ? s.materials : {})
  };

  s.hunters = s.hunters.map((h, i) => {
    const tpl =
      CHARACTER_POOL.find((c) => c.charId === h.charId || c.name === h.name) ||
      CHARACTER_POOL[0];
    const eq = {
      weapon: h.equipped?.weapon || null,
      armor: h.equipped?.armor || null,
      accessory: h.equipped?.accessory || null
    };
    const item = {
      ...tpl,
      ...h,
      id: h.id || "h_" + i,
      level: Math.max(1, Number(h.level) || 1),
      stars: Math.max(0, Math.min(5, Number(h.stars) || 0)),
      equipped: eq,
      theme: h.theme || tpl.theme || "hunter_e",
      stats: { ...tpl.stats, ...(h.stats || {}) },
      passive: { ...tpl.passive, ...(h.passive || {}) },
      skills:
        Array.isArray(h.skills) && h.skills.length
          ? h.skills
          : createHunterInstance(tpl).skills
    };
    item.power = calcHunterPower(item, s.inventory);
    return item;
  });

  const validIds = new Set(s.hunters.map((h) => h.id));
  if (!Array.isArray(s.team)) s.team = [];
  s.team = s.team.filter((id) => validIds.has(id)).slice(0, 4);
  if (s.team.length === 0 && s.hunters.length > 0) {
    s.team = s.hunters.slice(0, 4).map((h) => h.id);
  }

  s.ssrPity = Number(s.ssrPity) || 0;
  s.urPity = Number(s.urPity) || 0;
  if (!["NONE", "R", "R_SR"].includes(s.autoSellMode)) s.autoSellMode = "NONE";
  if (!["NONE", "R", "R_SR"].includes(s.autoSellEquipMode)) s.autoSellEquipMode = "NONE";
  if (!["NONE", "R", "R_SR"].includes(s.autoSellSkillMode)) s.autoSellSkillMode = "NONE";

  s.gateIndex = Math.max(0, Math.min(GATE_TIERS.length - 1, Number(s.gateIndex) || 0));
  s.storyIndex = Math.max(0, Math.min(STORY_CHAPTERS.length - 1, Number(s.storyIndex) || 0));
  s.towerFloor = Math.max(1, Math.min(100, Number(s.towerFloor) || 1));
  s.deadCount = Number(s.deadCount) || 0;
  s.arenaWins = Number(s.arenaWins) || 0;
  s.gatesCleared = Number(s.gatesCleared) || 0;
  s.storyCleared = Number(s.storyCleared) || 0;
  s.summonsDone = Number(s.summonsDone) || 0;
  s.levelUpsDone = Number(s.levelUpsDone) || 0;

  if (s.dailyDungeonDate !== todayKey()) {
    s.dailyDungeonDate = todayKey();
    s.dailyDungeonRunsLeft = 3;
  }
  return s;
}

function getGuildForUser(userId) {
  const mem = db.prepare("SELECT * FROM guild_members WHERE user_id=?").get(userId);
  if (!mem) return null;
  const g = db.prepare("SELECT * FROM guilds WHERE id=?").get(mem.guild_id);
  if (!g) return null;
  const countRow = db
    .prepare("SELECT COUNT(*) AS cnt FROM guild_members WHERE guild_id=?")
    .get(g.id);
  return { ...g, role: mem.role, memberCount: Number(countRow?.cnt || 1) };
}

function getCatalogPayload(userId) {
  return {
    gates: GATE_TIERS,
    storyChapters: STORY_CHAPTERS,
    missions: MISSION_TEMPLATES,
    shopItems: SHOP_ITEMS,
    loginRewards: DAILY_LOGIN_REWARDS,
    potionCatalog: POTION_CATALOG,
    materialCatalog: MATERIAL_CATALOG,
    classList: VALID_CLASSES,
    classTiers: CLASS_TIERS,
    secretClasses: SECRET_CLASSES,
    sellGoldMap: RARITY_SELL_GOLD,
    equipSellGoldMap: EQUIP_SELL_GOLD,
    skillSellGoldMap: SKILL_SELL_GOLD,
    heroRatesPublic: [
      { rarity: "R", rate: "70%" },
      { rarity: "SR", rate: "24%" },
      { rarity: "SSR", rate: "5%" },
      { rarity: "UR", rate: "1%" }
    ],
    equipRatesPublic: [
      { rarity: "R", rate: "50%" },
      { rarity: "SR", rate: "30%" },
      { rarity: "SSR", rate: "15%" },
      { rarity: "UR", rate: "5%" }
    ],
    skillRatesPublic: [
      { rarity: "R", rate: "50%" },
      { rarity: "SR", rate: "30%" },
      { rarity: "SSR", rate: "15%" },
      { rarity: "UR", rate: "5%" }
    ],
    today: todayKey(),
    guild: getGuildForUser(userId)
  };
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
app.use(express.json({ limit: "256kb" }));
app.use(sessionMiddleware);
app.use(
  "/api",
  rateLimit({
    windowMs: 60_000,
    limit: 600,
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
    text: `ยินดีต้อนรับ ${user.username} สู่ SHADOW HUNTER`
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

function loadAndSave(userId, mutator) {
  const row = db.prepare("SELECT data FROM saves WHERE user_id=?").get(userId);
  const s = normalizeSave(row ? JSON.parse(row.data) : null);
  const extra = mutator(s) || {};
  s.hunters.forEach((h) => {
    h.power = calcHunterPower(h, s.inventory);
  });
  s.playerPower = calcPlayerPower(s);
  s.playerStats = getPlayerEffectiveStats(s);
  s.teamPower = calcTeamPower(s);
  db.prepare("UPDATE saves SET data=?,updated_at=CURRENT_TIMESTAMP WHERE user_id=?").run(
    JSON.stringify(s),
    userId
  );
  return { save: s, ...extra };
}

app.post("/api/register", async (req, res) => {
  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "");
  const playerClass = VALID_CLASSES.includes(req.body.playerClass) ? req.body.playerClass : "";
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
      JSON.stringify(defaultSave(playerClass))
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
  const row = db.prepare("SELECT data FROM saves WHERE user_id=?").get(req.session.user.id);
  const s = normalizeSave(row ? JSON.parse(row.data) : null);
  s.playerPower = calcPlayerPower(s);
  s.playerStats = getPlayerEffectiveStats(s);
  s.teamPower = calcTeamPower(s);
  res.json({ save: s, ...getCatalogPayload(req.session.user.id) });
});

app.post("/api/player/class", requireAuth, (req, res) => {
  try {
    const nextClass = String(req.body.playerClass || "");
    if (!VALID_CLASSES.includes(nextClass)) throw new Error("คลาสไม่ถูกต้อง");
    const out = loadAndSave(req.session.user.id, (s) => {
      if (s.playerClassChosen && s.playerClass !== nextClass) {
        if (s.gold < 300) throw new Error("ต้องใช้ 300 Gold เพื่อรีเซ็ตคลาสใหม่");
        s.gold -= 300;
        s.secretClassUnlocked = false;
      }
      s.playerClass = nextClass;
      s.playerClassChosen = true;
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/player/advance", requireAuth, (req, res) => {
  try {
    const out = loadAndSave(req.session.user.id, (s) => {
      const nextTierNum = (Number(s.playerClassTier) || 1) + 1;
      const tierObj = CLASS_TIERS.find((t) => t.tier === nextTierNum);
      if (!tierObj) throw new Error("พัฒนาคลาสถึงขั้นสูงสุดแล้ว");
      if ((s.level || 1) < tierObj.reqLv) {
        throw new Error(`ต้องมีเลเวลผู้เล่นอย่างน้อย Lv.${tierObj.reqLv}`);
      }
      if ((s.gold || 0) < tierObj.costGold) {
        throw new Error(`Gold ไม่พอ (ต้องใช้ ${tierObj.costGold} Gold)`);
      }
      if ((s.materials.mat_shadow_shard || 0) < tierObj.costShard) {
        throw new Error(`เศษเงาบริสุทธิ์ไม่พอ (ต้องใช้ ${tierObj.costShard} ชิ้น)`);
      }
      if ((s.materials.mat_mana_core || 0) < tierObj.costCore) {
        throw new Error(`แกนผลึกมานาไม่พอ (ต้องใช้ ${tierObj.costCore} ชิ้น)`);
      }
      s.gold -= tierObj.costGold;
      s.materials.mat_shadow_shard -= tierObj.costShard;
      s.materials.mat_mana_core -= tierObj.costCore;
      s.playerClassTier = nextTierNum;
      return { tierObj };
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/player/secret-class", requireAuth, (req, res) => {
  try {
    const out = loadAndSave(req.session.user.id, (s) => {
      if (s.secretClassUnlocked) throw new Error("ปลดล็อกคลาสลับของคลาสนี้แล้ว");
      const sec = SECRET_CLASSES[s.playerClass];
      if (!sec) throw new Error("ไม่พบข้อมูลคลาสลับ");
      if ((s.level || 1) < sec.reqLv) {
        throw new Error(`ต้องมีเลเวลผู้เล่นอย่างน้อย Lv.${sec.reqLv}`);
      }
      if (!sec.checkReq(s)) {
        throw new Error(`ยังไม่ผ่านเงื่อนไขเฉพาะของคลาส (${sec.condText})`);
      }
      if ((s.gold || 0) < sec.costGold) {
        throw new Error(`Gold ไม่พอ (ต้องใช้ ${sec.costGold} Gold)`);
      }
      if ((s.materials.mat_shadow_shard || 0) < sec.costShard) {
        throw new Error(`เศษเงาบริสุทธิ์ไม่พอ (ต้องใช้ ${sec.costShard} ชิ้น)`);
      }
      if ((s.materials.mat_mana_core || 0) < sec.costCore) {
        throw new Error(`แกนผลึกมานาไม่พอ (ต้องใช้ ${sec.costCore} ชิ้น)`);
      }
      s.gold -= sec.costGold;
      s.materials.mat_shadow_shard -= sec.costShard;
      s.materials.mat_mana_core -= sec.costCore;
      s.secretClassUnlocked = true;
      return { secretClass: sec };
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/skill/summon", requireAuth, (req, res) => {
  try {
    const count = [1, 10, 50, 100].includes(Number(req.body?.count)) ? Number(req.body.count) : 1;
    const out = loadAndSave(req.session.user.id, (s) => {
      const totalCost = 10 * count;
      if (s.gems < totalCost) {
        throw new Error(`Gems ไม่เพียงพอ (ต้องใช้ ${totalCost} Gems สำหรับ ${count} ครั้ง)`);
      }
      s.gems -= totalCost;

      const results = [];
      let autoSoldCount = 0;
      let autoSoldGold = 0;
      const rarityCounts = { R: 0, SR: 0, SSR: 0, UR: 0 };

      for (let i = 0; i < count; i++) {
        const sk = rollPlayerSkill();
        rarityCounts[sk.rarity] = (rarityCounts[sk.rarity] || 0) + 1;
        const shouldAutoSell =
          (s.autoSellSkillMode === "R" && sk.rarity === "R") ||
          (s.autoSellSkillMode === "R_SR" && (sk.rarity === "R" || sk.rarity === "SR"));

        if (shouldAutoSell) {
          const g = SKILL_SELL_GOLD[sk.rarity] || 65;
          s.gold += g;
          autoSoldCount++;
          autoSoldGold += g;
          results.push({ ...sk, autoSold: true, autoGold: g });
        } else {
          s.skillInventory.push(sk);
          if (s.playerEquippedSkills.length < 3) {
            s.playerEquippedSkills.push(sk.id);
          }
          results.push({ ...sk, autoSold: false, autoGold: 0 });
        }
      }

      const last = results[results.length - 1];
      return {
        count,
        results,
        skill: last,
        autoSold: count === 1 ? last.autoSold : autoSoldCount > 0,
        autoGold: count === 1 ? last.autoGold : autoSoldGold,
        autoSoldCount,
        autoSoldGold,
        rarityCounts
      };
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/skill/autosell", requireAuth, (req, res) => {
  try {
    const mode = String(req.body.autoSellSkillMode || "NONE");
    if (!["NONE", "R", "R_SR"].includes(mode)) throw new Error("โหมดออโต้ขายสกิลไม่ถูกต้อง");
    const out = loadAndSave(req.session.user.id, (s) => {
      s.autoSellSkillMode = mode;
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/skill/toggle", requireAuth, (req, res) => {
  try {
    const out = loadAndSave(req.session.user.id, (s) => {
      const skillId = String(req.body.skillId || "");
      const sk = s.skillInventory.find((x) => x.id === skillId);
      if (!sk) throw new Error("ไม่พบสกิลนี้");
      const idx = s.playerEquippedSkills.indexOf(skillId);
      if (idx >= 0) {
        s.playerEquippedSkills.splice(idx, 1);
      } else {
        if (s.playerEquippedSkills.length >= 3) {
          throw new Error("ตัวเราใส่สกิลได้สูงสุด 3 สกิล");
        }
        s.playerEquippedSkills.push(skillId);
      }
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/skill/auto", requireAuth, (req, res) => {
  try {
    const out = loadAndSave(req.session.user.id, (s) => {
      if (!s.skillInventory.length) throw new Error("ไม่มีสกิลในคลัง");
      const sorted = [...s.skillInventory].sort((a, b) => {
        const rDiff = (RARITY_ORDER[b.rarity] || 1) - (RARITY_ORDER[a.rarity] || 1);
        return rDiff !== 0 ? rDiff : (b.mult || 1) - (a.mult || 1);
      });
      const chosen = [];
      const seenTpl = new Set();
      for (const sk of sorted) {
        if (chosen.length >= 3) break;
        if (!seenTpl.has(sk.tplId)) {
          chosen.push(sk.id);
          seenTpl.add(sk.tplId);
        }
      }
      for (const sk of sorted) {
        if (chosen.length >= 3) break;
        if (!chosen.includes(sk.id)) chosen.push(sk.id);
      }
      s.playerEquippedSkills = chosen;
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/skill/sell", requireAuth, (req, res) => {
  try {
    const out = loadAndSave(req.session.user.id, (s) => {
      const skillId = String(req.body.skillId || "");
      const idx = s.skillInventory.findIndex((x) => x.id === skillId);
      if (idx === -1) throw new Error("ไม่พบสกิลนี้");
      if (s.playerEquippedSkills.includes(skillId)) {
        throw new Error("กรุณาถอดสกิลออกก่อนขาย");
      }
      const sk = s.skillInventory[idx];
      const goldGain = SKILL_SELL_GOLD[sk.rarity] || 65;
      s.skillInventory.splice(idx, 1);
      s.gold += goldGain;
      return { soldSkill: sk, goldGain };
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/team", requireAuth, (req, res) => {
  try {
    const out = loadAndSave(req.session.user.id, (s) => {
      const ids = Array.isArray(req.body.teamIds) ? req.body.teamIds.map(String) : [];
      const validIds = new Set(s.hunters.map((h) => h.id));
      const nextTeam = [...new Set(ids)].filter((x) => validIds.has(x)).slice(0, 4);
      s.team = nextTeam;
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/team/auto", requireAuth, (req, res) => {
  try {
    const out = loadAndSave(req.session.user.id, (s) => {
      const ranked = [...s.hunters].sort(
        (a, b) => calcHunterPower(b, s.inventory) - calcHunterPower(a, s.inventory)
      );
      s.team = ranked.slice(0, 4).map((h) => h.id);
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/hunter/levelup", requireAuth, (req, res) => {
  try {
    const out = loadAndSave(req.session.user.id, (s) => {
      const h = s.hunters.find((x) => x.id === String(req.body.hunterId || ""));
      if (!h) throw new Error("ไม่พบฮันเตอร์");
      const costGold = (h.level || 1) * 85;
      if (s.gold < costGold) throw new Error(`Gold ไม่พอ (ต้องใช้ ${costGold} Gold)`);
      s.gold -= costGold;
      h.level = (h.level || 1) + 1;
      h.power = calcHunterPower(h, s.inventory);
      s.levelUpsDone = (s.levelUpsDone || 0) + 1;
      return { hunter: h };
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/hunter/starup", requireAuth, (req, res) => {
  try {
    const out = loadAndSave(req.session.user.id, (s) => {
      const targetId = String(req.body.hunterId || "");
      const target = s.hunters.find((x) => x.id === targetId);
      if (!target) throw new Error("ไม่พบฮันเตอร์เป้าหมาย");
      if ((target.stars || 0) >= 5) throw new Error("ฮันเตอร์ตัวนี้อัพดาวสูงสุด 5★ แล้ว");

      const dupeIdx = s.hunters.findIndex(
        (x) => x.id !== target.id && x.charId === target.charId
      );
      if (dupeIdx === -1) {
        throw new Error(`ต้องมีตัวซ้ำของ "${target.name}" อย่างน้อย 1 ตัว`);
      }

      const dupe = s.hunters[dupeIdx];
      s.hunters.splice(dupeIdx, 1);
      s.team = (s.team || []).filter((id) => id !== dupe.id);

      target.stars = (target.stars || 0) + 1;
      target.power = calcHunterPower(target, s.inventory);
      return { hunter: target, consumed: dupe };
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/hunter/sell", requireAuth, (req, res) => {
  try {
    const out = loadAndSave(req.session.user.id, (s) => {
      const hid = String(req.body.hunterId || "");
      const idx = s.hunters.findIndex((x) => x.id === hid);
      if (idx === -1) throw new Error("ไม่พบฮันเตอร์");
      const target = s.hunters[idx];
      const goldGain = RARITY_SELL_GOLD[target.rarity] || 85;
      s.hunters.splice(idx, 1);
      s.team = (s.team || []).filter((id) => id !== hid);
      s.gold += goldGain;
      return { soldHunter: target, goldGain };
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/summon/autosell", requireAuth, (req, res) => {
  try {
    const mode = String(req.body.autoSellMode || "NONE");
    if (!["NONE", "R", "R_SR"].includes(mode)) throw new Error("โหมดออโต้ขายไม่ถูกต้อง");
    const out = loadAndSave(req.session.user.id, (s) => {
      s.autoSellMode = mode;
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/equip/autosell", requireAuth, (req, res) => {
  try {
    const mode = String(req.body.autoSellEquipMode || "NONE");
    if (!["NONE", "R", "R_SR"].includes(mode)) throw new Error("โหมดออโต้ขายอุปกรณ์ไม่ถูกต้อง");
    const out = loadAndSave(req.session.user.id, (s) => {
      s.autoSellEquipMode = mode;
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/equip/enhance", requireAuth, (req, res) => {
  try {
    const useProtection = Boolean(req.body?.useProtection);
    const out = loadAndSave(req.session.user.id, (s) => {
      const eid = String(req.body.equipId || "");
      const idx = s.inventory.findIndex((x) => x.id === eid);
      if (idx === -1) throw new Error("ไม่พบอุปกรณ์นี้");
      const eq = s.inventory[idx];
      const curLv = Number(eq.enhance || 0);
      if (curLv >= 15) throw new Error("ตีบวกสูงสุด +15 แล้ว");

      const costGold = (curLv + 1) * 140;
      const costShard = Math.max(1, Math.floor((curLv + 2) / 2));
      const riskStage = curLv >= 5; // ตีบวกเพื่อขึ้นเป็น +6 ขึ้นไป มีโอกาสแตก
      const needProtCore = riskStage && useProtection ? 1 : 0;

      if (s.gold < costGold) throw new Error(`Gold ไม่พอ (ต้องใช้ ${costGold} Gold)`);
      if ((s.materials.mat_shadow_shard || 0) < costShard) {
        throw new Error(`เศษเงาบริสุทธิ์ไม่พอ (ต้องใช้ ${costShard} ชิ้น)`);
      }
      if (needProtCore > 0 && (s.materials.mat_mana_core || 0) < needProtCore) {
        throw new Error("แกนผลึกมานาไม่พอสำหรับกันแตก (ต้องใช้ 1 ชิ้น)");
      }

      s.gold -= costGold;
      s.materials.mat_shadow_shard -= costShard;
      if (needProtCore > 0) {
        s.materials.mat_mana_core -= needProtCore;
      }

      const successRate = !riskStage
        ? 1.0
        : Math.max(0.4, 0.85 - (curLv - 5) * 0.05);

      if (Math.random() < successRate) {
        eq.enhance = curLv + 1;
        return { equip: eq, outcome: "SUCCESS", successRate: Math.round(successRate * 100) };
      }

      if (useProtection) {
        eq.enhance = Math.max(6, curLv - 1);
        return { equip: eq, outcome: "DOWNGRADED", successRate: Math.round(successRate * 100) };
      }

      if (s.playerEquipped && s.playerEquipped[eq.slot] === eid) {
        s.playerEquipped[eq.slot] = null;
      }
      s.hunters.forEach((h) => {
        if (h.equipped && h.equipped[eq.slot] === eid) {
          h.equipped[eq.slot] = null;
        }
      });
      s.inventory.splice(idx, 1);
      return { equip: eq, outcome: "BROKEN", successRate: Math.round(successRate * 100) };
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/equip/fuse", requireAuth, (req, res) => {
  try {
    const rarity = String(req.body.rarity || "R");
    const nextMap = { R: "SR", SR: "SSR", SSR: "UR" };
    const nextRarity = nextMap[rarity];
    if (!nextRarity) throw new Error("หลอมรวมได้เฉพาะแรงก์ R, SR หรือ SSR เท่านั้น");

    const out = loadAndSave(req.session.user.id, (s) => {
      const usedIds = new Set([
        s.playerEquipped?.weapon,
        s.playerEquipped?.armor,
        s.playerEquipped?.accessory
      ].filter(Boolean));
      s.hunters.forEach((h) => {
        if (h.equipped?.weapon) usedIds.add(h.equipped.weapon);
        if (h.equipped?.armor) usedIds.add(h.equipped.armor);
        if (h.equipped?.accessory) usedIds.add(h.equipped.accessory);
      });

      const candidates = s.inventory.filter(
        (eq) => eq.rarity === rarity && !usedIds.has(eq.id)
      );
      if (candidates.length < 3) {
        throw new Error(`ต้องมีอุปกรณ์แรงก์ ${rarity} ที่ไม่ได้สวมใส่อย่างน้อย 3 ชิ้น (มี ${candidates.length}/3)`);
      }
      const costGold = rarity === "R" ? 200 : rarity === "SR" ? 500 : 1200;
      if (s.gold < costGold) throw new Error(`Gold ไม่พอ (ต้องใช้ ${costGold} Gold)`);
      s.gold -= costGold;

      const burnIds = new Set(candidates.slice(0, 3).map((x) => x.id));
      s.inventory = s.inventory.filter((eq) => !burnIds.has(eq.id));

      const pool = EQUIP_TEMPLATES.filter((t) => t.rarity === nextRarity);
      const tpl = pool[Math.floor(Math.random() * pool.length)] || EQUIP_TEMPLATES[0];
      const created = createEquipmentInstance(tpl);
      s.inventory.push(created);
      return { created, burnedRarity: rarity };
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/equip/sell", requireAuth, (req, res) => {
  try {
    const out = loadAndSave(req.session.user.id, (s) => {
      const eid = String(req.body.equipId || "");
      const idx = s.inventory.findIndex((x) => x.id === eid);
      if (idx === -1) throw new Error("ไม่พบอุปกรณ์นี้");
      const inUsePlayer = Object.values(s.playerEquipped || {}).includes(eid);
      const inUseHunter = s.hunters.some(
        (h) => h.equipped?.weapon === eid || h.equipped?.armor === eid || h.equipped?.accessory === eid
      );
      if (inUsePlayer || inUseHunter) throw new Error("กรุณาถอดอุปกรณ์ออกก่อนขาย");
      const eq = s.inventory[idx];
      const goldGain = (EQUIP_SELL_GOLD[eq.rarity] || 75) + (eq.enhance || 0) * 50;
      s.inventory.splice(idx, 1);
      s.gold += goldGain;
      return { soldEquip: eq, goldGain };
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/equip/toggle", requireAuth, (req, res) => {
  try {
    const out = loadAndSave(req.session.user.id, (s) => {
      const targetType = req.body.targetType === "player" ? "player" : "hunter";
      const eq = s.inventory.find((x) => x.id === String(req.body.equipId || ""));
      if (!eq) throw new Error("ไม่พบอุปกรณ์");

      const clearEquipFromEveryone = (equipId, slot) => {
        if (s.playerEquipped && s.playerEquipped[slot] === equipId) {
          s.playerEquipped[slot] = null;
        }
        s.hunters.forEach((other) => {
          if (other.equipped && other.equipped[slot] === equipId) {
            other.equipped[slot] = null;
          }
        });
      };

      if (targetType === "player") {
        s.playerEquipped = s.playerEquipped || { weapon: null, armor: null, accessory: null };
        if (s.playerEquipped[eq.slot] === eq.id) {
          s.playerEquipped[eq.slot] = null;
        } else {
          clearEquipFromEveryone(eq.id, eq.slot);
          s.playerEquipped[eq.slot] = eq.id;
        }
        return { targetName: "ตัวเรา (Player)" };
      } else {
        const h = s.hunters.find((x) => x.id === String(req.body.hunterId || ""));
        if (!h) throw new Error("ไม่พบฮันเตอร์");
        h.equipped = h.equipped || { weapon: null, armor: null, accessory: null };
        if (h.equipped[eq.slot] === eq.id) {
          h.equipped[eq.slot] = null;
        } else {
          clearEquipFromEveryone(eq.id, eq.slot);
          h.equipped[eq.slot] = eq.id;
        }
        h.power = calcHunterPower(h, s.inventory);
        return { targetName: h.name };
      }
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/equip/auto", requireAuth, (req, res) => {
  try {
    const out = loadAndSave(req.session.user.id, (s) => {
      const targetType = req.body.targetType === "player" ? "player" : "hunter";
      const targetId = String(req.body.hunterId || "");

      const usedByOthers = new Set();
      if (targetType !== "player") {
        Object.values(s.playerEquipped || {}).forEach((id) => id && usedByOthers.add(id));
      }
      s.hunters.forEach((other) => {
        if (targetType === "player" || other.id !== targetId) {
          if (other.equipped?.weapon) usedByOthers.add(other.equipped.weapon);
          if (other.equipped?.armor) usedByOthers.add(other.equipped.armor);
          if (other.equipped?.accessory) usedByOthers.add(other.equipped.accessory);
        }
      });

      const pickBest = (slot) => {
        const candidates = s.inventory
          .filter((eq) => eq.slot === slot && !usedByOthers.has(eq.id))
          .sort((a, b) => calcEquipScore(b) - calcEquipScore(a));
        return candidates[0]?.id || null;
      };

      if (targetType === "player") {
        s.playerEquipped = {
          weapon: pickBest("weapon"),
          armor: pickBest("armor"),
          accessory: pickBest("accessory")
        };
        return { targetName: "ตัวเรา (Player)" };
      } else {
        const h = s.hunters.find((x) => x.id === targetId);
        if (!h) throw new Error("ไม่พบฮันเตอร์");
        h.equipped = {
          weapon: pickBest("weapon"),
          armor: pickBest("armor"),
          accessory: pickBest("accessory")
        };
        h.power = calcHunterPower(h, s.inventory);
        return { targetName: h.name };
      }
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/bag/potion/use", requireAuth, (req, res) => {
  try {
    const out = loadAndSave(req.session.user.id, (s) => {
      const potionId = String(req.body.potionId || "");
      const hunterId = String(req.body.hunterId || "");
      const pot = POTION_CATALOG.find((p) => p.itemId === potionId);
      if (!pot) throw new Error("ไม่พบโพชั่นนี้");
      const curCount = Number(s.potions[potionId] || 0);
      if (curCount <= 0) throw new Error("โพชั่นในกระเป๋าไม่พอ");
      const h = s.hunters.find((x) => x.id === hunterId);
      if (!h) throw new Error("ไม่พบฮันเตอร์เป้าหมาย");

      s.potions[potionId] = curCount - 1;
      h.level = (h.level || 1) + pot.lvGain;
      h.power = calcHunterPower(h, s.inventory);
      s.levelUpsDone = (s.levelUpsDone || 0) + pot.lvGain;
      return { hunter: h, potion: pot };
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/bag/material/salvage", requireAuth, (req, res) => {
  try {
    const out = loadAndSave(req.session.user.id, (s) => {
      const matId = String(req.body.materialId || "");
      const mat = MATERIAL_CATALOG.find((m) => m.itemId === matId);
      if (!mat) throw new Error("ไม่พบวัตถุดิบนี้");
      const curCount = Number(s.materials[matId] || 0);
      if (curCount <= 0) throw new Error("วัตถุดิบในกระเป๋าไม่พอ");
      s.materials[matId] = curCount - 1;
      s.gold += mat.goldValue;
      return { material: mat, goldGain: mat.goldValue };
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/equip/roll", requireAuth, (req, res) => {
  try {
    const payWith = req.body.payWith === "gold" ? "gold" : "gems";
    const count = [1, 10, 50, 100].includes(Number(req.body.count)) ? Number(req.body.count) : 1;
    const out = loadAndSave(req.session.user.id, (s) => {
      const unitCost = payWith === "gold" ? 250 : 10;
      const totalCost = unitCost * count;
      if (payWith === "gold") {
        if (s.gold < totalCost) throw new Error(`Gold ไม่พอ (ต้องใช้ ${totalCost} Gold สำหรับ ${count} ครั้ง)`);
        s.gold -= totalCost;
      } else {
        if (s.gems < totalCost) throw new Error(`Gems ไม่พอ (ต้องใช้ ${totalCost} Gems สำหรับ ${count} ครั้ง)`);
        s.gems -= totalCost;
      }

      const results = [];
      let autoSoldCount = 0;
      let autoSoldGold = 0;
      const rarityCounts = { R: 0, SR: 0, SSR: 0, UR: 0 };

      for (let i = 0; i < count; i++) {
        const item = rollEquipment();
        rarityCounts[item.rarity] = (rarityCounts[item.rarity] || 0) + 1;
        const shouldAutoSell =
          (s.autoSellEquipMode === "R" && item.rarity === "R") ||
          (s.autoSellEquipMode === "R_SR" && (item.rarity === "R" || item.rarity === "SR"));

        if (shouldAutoSell) {
          const g = EQUIP_SELL_GOLD[item.rarity] || 75;
          s.gold += g;
          autoSoldCount++;
          autoSoldGold += g;
          results.push({ ...item, autoSold: true, autoGold: g });
        } else {
          s.inventory.push(item);
          results.push({ ...item, autoSold: false, autoGold: 0 });
        }
      }

      const last = results[results.length - 1];
      return {
        count,
        results,
        item: last,
        autoSold: count === 1 ? last.autoSold : autoSoldCount > 0,
        autoGold: count === 1 ? last.autoGold : autoSoldGold,
        autoSoldCount,
        autoSoldGold,
        rarityCounts
      };
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/save/import", requireAuth, (req, res) => {
  try {
    const incoming = req.body?.saveData;
    if (!incoming || typeof incoming !== "object") {
      throw new Error("รูปแบบไฟล์ข้อมูลเซฟไม่ถูกต้อง");
    }
    const out = loadAndSave(req.session.user.id, (s) => {
      const normalized = normalizeSave(incoming);
      Object.assign(s, normalized);
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/missions/claim", requireAuth, (req, res) => {
  try {
    const missionId = String(req.body.missionId || "");
    const m = MISSION_TEMPLATES.find((x) => x.id === missionId);
    if (!m) throw new Error("ไม่พบภารกิจนี้");
    const out = loadAndSave(req.session.user.id, (s) => {
      if (s.claimedMissions.includes(m.id)) {
        throw new Error("รับรางวัลภารกิจนี้ไปแล้ว");
      }
      const curVal = Number(s[m.statKey] || 0);
      if (curVal < m.target) {
        throw new Error(`ยังไม่ครบเงื่อนไข (${curVal}/${m.target})`);
      }
      s.claimedMissions.push(m.id);
      s.gold += m.rewardGold;
      s.gems += m.rewardGems;
      return { claimed: m };
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/shop/buy", requireAuth, (req, res) => {
  try {
    const itemDef = SHOP_ITEMS.find((x) => x.id === String(req.body.itemId || ""));
    if (!itemDef) return res.status(404).json({ error: "ไม่พบสินค้า" });
    const out = loadAndSave(req.session.user.id, (s) => {
      if (s.gold < itemDef.costGold) throw new Error("Gold ไม่เพียงพอ");
      s.gold -= itemDef.costGold;
      if (itemDef.gemsAdd) s.gems += itemDef.gemsAdd;
      if (itemDef.dailyRunsAdd) {
        s.dailyDungeonRunsLeft = (s.dailyDungeonRunsLeft || 0) + itemDef.dailyRunsAdd;
      }
      let rolled = null;
      if (itemDef.freeGearRoll) {
        rolled = rollEquipment();
        s.inventory.push(rolled);
      }
      return { bought: itemDef, rolled };
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/login-reward/claim", requireAuth, (req, res) => {
  try {
    const today = todayKey();
    const out = loadAndSave(req.session.user.id, (s) => {
      if (s.loginClaimDate === today) {
        throw new Error("รับรางวัลล็อกอินของวันนี้ไปแล้ว");
      }
      s.loginClaimDate = today;
      s.loginStreak = (Number(s.loginStreak) || 0) + 1;
      const idx = (s.loginStreak - 1) % DAILY_LOGIN_REWARDS.length;
      const rew = DAILY_LOGIN_REWARDS[idx];
      s.gold += rew.gold;
      s.gems += rew.gems;
      return { claimed: rew, streak: s.loginStreak };
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/guild/create", requireAuth, (req, res) => {
  const uid = req.session.user.id;
  const name = String(req.body.name || "").trim();
  if (!/^[a-zA-Z0-9ก-๙_ ]{3,20}$/.test(name)) {
    return res.status(400).json({ error: "ชื่อกิลต้องยาว 3–20 ตัวอักษร" });
  }
  if (getGuildForUser(uid)) {
    return res.status(400).json({ error: "คุณสังกัดกิลอยู่แล้ว" });
  }
  try {
    const info = db
      .prepare("INSERT INTO guilds(name,leader_id,level,exp) VALUES(?,?,1,0)")
      .run(name, uid);
    db.prepare("INSERT INTO guild_members(user_id,guild_id,role) VALUES(?,?,'LEADER')").run(
      uid,
      Number(info.lastInsertRowid)
    );
    res.json({ guild: getGuildForUser(uid) });
  } catch (e) {
    if (String(e).includes("UNIQUE")) {
      return res.status(409).json({ error: "มีชื่อกิลนี้แล้ว" });
    }
    res.status(500).json({ error: "สร้างกิลไม่สำเร็จ" });
  }
});

app.post("/api/guild/join", requireAuth, (req, res) => {
  const uid = req.session.user.id;
  if (getGuildForUser(uid)) {
    return res.status(400).json({ error: "คุณสังกัดกิลอยู่แล้ว" });
  }
  const guildId = Number(req.body.guildId);
  const g = db.prepare("SELECT * FROM guilds WHERE id=?").get(guildId);
  if (!g) return res.status(404).json({ error: "ไม่พบกิลนี้" });
  db.prepare("INSERT INTO guild_members(user_id,guild_id,role) VALUES(?,?,'MEMBER')").run(
    uid,
    guildId
  );
  res.json({ guild: getGuildForUser(uid) });
});

app.get("/api/guild/list", requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT g.id, g.name, g.level, g.exp, COUNT(m.user_id) AS memberCount
       FROM guilds g LEFT JOIN guild_members m ON g.id = m.guild_id
       GROUP BY g.id ORDER BY g.level DESC, g.id DESC LIMIT 20`
    )
    .all();
  res.json({ guilds: rows, currentGuild: getGuildForUser(req.session.user.id) });
});

app.post("/api/guild/donate", requireAuth, (req, res) => {
  const uid = req.session.user.id;
  const g = getGuildForUser(uid);
  if (!g) return res.status(400).json({ error: "คุณยังไม่มีกิล" });
  try {
    const out = loadAndSave(uid, (s) => {
      if (s.gold < 200) throw new Error("ต้องใช้ 200 Gold เพื่อบริจาคให้กิล");
      s.gold -= 200;
    });
    let nextExp = g.exp + 50;
    let nextLv = g.level;
    while (nextExp >= nextLv * 100) {
      nextExp -= nextLv * 100;
      nextLv++;
    }
    db.prepare("UPDATE guilds SET level=?, exp=? WHERE id=?").run(nextLv, nextExp, g.id);
    res.json({ ...out, guild: getGuildForUser(uid) });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/gate/select", requireAuth, (req, res) => {
  try {
    const out = loadAndSave(req.session.user.id, (s) => {
      const idx = Number(req.body.gateIndex);
      if (!Number.isInteger(idx) || idx < 0 || idx >= GATE_TIERS.length) {
        throw new Error("แรงก์เกตไม่ถูกต้อง");
      }
      s.gateIndex = idx;
      return { gate: getGateInfo(idx) };
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/story/select", requireAuth, (req, res) => {
  try {
    const out = loadAndSave(req.session.user.id, (s) => {
      const idx = Number(req.body.storyIndex);
      if (!Number.isInteger(idx) || idx < 0 || idx >= STORY_CHAPTERS.length) {
        throw new Error("บทสตอรี่ไม่ถูกต้อง");
      }
      s.storyIndex = idx;
      return { story: getStoryInfo(idx) };
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/summon", requireAuth, (req, res) => {
  try {
    const count = [1, 10, 50, 100].includes(Number(req.body && req.body.count))
      ? Number(req.body.count)
      : 1;
    const out = loadAndSave(req.session.user.id, (s) => {
      const totalCost = 10 * count;
      if (s.gems < totalCost) {
        throw new Error(`เพชรไม่เพียงพอ ต้องใช้ ${totalCost} เพชรสำหรับ ${count} ครั้ง`);
      }
      s.gems -= totalCost;

      const results = [];
      let autoSoldCount = 0;
      let autoSoldGold = 0;
      const rarityCounts = { R: 0, SR: 0, SSR: 0, UR: 0, SECRET: 0 };

      for (let i = 0; i < count; i++) {
        const hero = rollCharacterSingle(s);
        rarityCounts[hero.rarity] = (rarityCounts[hero.rarity] || 0) + 1;
        s.summonsDone = (s.summonsDone || 0) + 1;

        const shouldAutoSell =
          (s.autoSellMode === "R" && hero.rarity === "R") ||
          (s.autoSellMode === "R_SR" && (hero.rarity === "R" || hero.rarity === "SR"));

        if (shouldAutoSell) {
          const g = RARITY_SELL_GOLD[hero.rarity] || 85;
          s.gold += g;
          autoSoldCount++;
          autoSoldGold += g;
          results.push({ ...hero, autoSold: true, autoGold: g });
        } else {
          s.hunters.push(hero);
          if (s.team.length < 4) s.team.push(hero.id);
          results.push({ ...hero, autoSold: false, autoGold: 0 });
        }
      }

      const last = results[results.length - 1];
      return {
        count,
        results,
        hero: last,
        autoSold: count === 1 ? last.autoSold : autoSoldCount > 0,
        autoGold: count === 1 ? last.autoGold : autoSoldGold,
        autoSoldCount,
        autoSoldGold,
        rarityCounts
      };
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

function simulateBattle(s, { title, danger, mult, allowPermadeath, enemyLabel }) {
  const pEff = getPlayerEffectiveStats(s);
  const pBase = CLASS_BASE_STATS[s.playerClass] || CLASS_BASE_STATS["นักรบ"];
  const secObj = s.secretClassUnlocked ? SECRET_CLASSES[s.playerClass] : null;
  const equippedSkillObjs = (s.playerEquippedSkills || [])
    .map((sid) => (s.skillInventory || []).find((x) => x.id === sid))
    .filter(Boolean);
  const playerSkills = equippedSkillObjs.length
    ? equippedSkillObjs
    : (CLASS_SKILLS[s.playerClass] || CLASS_SKILLS["นักรบ"]).slice(0, 2);

  const playerUnit = {
    hunterId: null,
    isPlayer: true,
    instanceId: "ally_player",
    side: "ally",
    charId: "player_monarch",
    name: secObj ? `ตัวเรา [${secObj.name}]` : `ตัวเรา [${s.playerClass}]`,
    rarity: secObj ? "SECRET" : "MONARCH",
    role: s.playerClass,
    theme: secObj?.theme || pBase.theme || "jinwoo",
    maxHp: pEff.hp,
    currentHp: pEff.hp,
    shield: s.playerClass === "แทงก์" ? 45 : 0,
    atk: pEff.atk,
    def: pEff.def,
    spd: pEff.spd,
    skills: playerSkills,
    passiveUsed: false
  };

  const orderedHunters = (s.team || [])
    .map((tid) => s.hunters.find((h) => h.id === tid))
    .filter(Boolean)
    .slice(0, 4);

  const squadUnits = orderedHunters.map((h, idx) => {
    const eff = getEffectiveStats(h, s.inventory);
    return {
      hunterId: h.id,
      isPlayer: false,
      instanceId: "ally_" + idx,
      side: "ally",
      charId: h.charId || "default",
      name: h.name,
      rarity: h.rarity,
      role: h.role,
      theme: h.theme || "hunter_e",
      maxHp: eff.hp,
      currentHp: eff.hp,
      shield: h.charId === "kim_sangshik" ? 35 : 0,
      atk: eff.atk,
      def: eff.def,
      spd: eff.spd,
      skills:
        Array.isArray(h.skills) && h.skills.length
          ? h.skills
          : CLASS_SKILLS["นักรบ"].slice(0, 2),
      passiveUsed: false
    };
  });

  const team = [playerUnit, ...squadUnits];

  const enemies = [
    {
      instanceId: "enemy_0",
      side: "enemy",
      charId: "mob",
      name: `${enemyLabel} Vanguard`,
      rarity: mult >= 4.5 ? "SR" : "R",
      role: "นักรบ",
      theme: mult >= 4.5 ? "shadow" : "goblin",
      maxHp: Math.round(135 * mult),
      currentHp: Math.round(135 * mult),
      shield: 0,
      atk: Math.round(23 * mult),
      def: Math.round(10 * mult),
      spd: 12,
      skills: [CLASS_SKILLS["นักรบ"][0], CLASS_SKILLS["นักรบ"][1]]
    },
    {
      instanceId: "enemy_1",
      side: "enemy",
      charId: "boss",
      name: `${enemyLabel} Commander`,
      rarity: mult >= 6 ? "UR" : "SSR",
      role: "จอมเวท",
      theme: mult >= 6 ? "dragon" : "brute",
      maxHp: Math.round(215 * mult),
      currentHp: Math.round(215 * mult),
      shield: 0,
      atk: Math.round(30 * mult),
      def: Math.round(14 * mult),
      spd: 15,
      skills: [CLASS_SKILLS["นักรบ"][2], CLASS_SKILLS["จอมเวท"][0]]
    }
  ];

  if (team.some((a) => a.charId === "antares" || a.charId === "secret_architect")) {
    enemies.forEach((e) => {
      e.def = Math.round(e.def * 0.78);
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
            ally.currentHp = Math.min(ally.maxHp, ally.currentHp + 28);
            events.push({
              type: "heal",
              attackerId: a.instanceId,
              targetId: ally.instanceId,
              skillName: "Sanctuary of Light",
              amount: 28,
              targetHp: ally.currentHp,
              targetMaxHp: ally.maxHp,
              targetShield: ally.shield,
              log: `[พาสซีพ] ${a.name} ฮีล ${ally.name} +28 HP (${ally.currentHp}/${ally.maxHp})`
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
        const healTargets =
          skill.type === "heal_all" || skill.type === "shield_all"
            ? allies
            : skill.type === "shield"
            ? [actor]
            : [[...allies].sort((a, b) => a.currentHp / a.maxHp - b.currentHp / b.maxHp)[0]];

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
            const healAmt = Math.max(12, Math.round(actor.atk * healMult));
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
        skill.type === "aoe" ? foes : [foes[Math.floor(Math.random() * foes.length)]];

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
          0.15 +
          (skill.critBonus || 0) +
          (actor.charId === "goblin_scout" ? 0.15 : 0) +
          (actor.charId === "secret_jinwoo_monarch" ? 0.2 : 0);
        const isCrit = Math.random() < critChance;

        let effectiveDef = target.def;
        if (actor.charId === "cha_haein" && isCrit) effectiveDef *= 0.75;

        let rawDmg = atkStat * mult - effectiveDef * 0.42;
        if (isCrit) rawDmg *= actor.charId === "secret_jinwoo_monarch" ? 1.7 : 1.5;

        if (target.charId === "e_rank_hunter" && !target.passiveUsed) {
          rawDmg *= 0.65;
          target.passiveUsed = true;
        }
        if (target.charId === "shadow_knight") rawDmg *= 0.85;
        if (target.charId === "secret_bellion") rawDmg *= 0.8;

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

        const lethalAlly =
          allowPermadeath && !target.isPlayer && target.side === "ally" && target.currentHp <= 0;
        const koPlayer = target.isPlayer && target.currentHp <= 0;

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
            lethalAlly ? " [ตายถาวร!]" : koPlayer ? " [หมดสติ - ไม่ตายถาวร]" : ""
          }`
        });

        if (
          skill.type === "lifesteal" ||
          actor.charId === "beru" ||
          actor.charId === "sung_jinwoo_awakened" ||
          actor.charId === "secret_jinwoo_monarch" ||
          actor.charId === "secret_bellion"
        ) {
          const drainRate =
            skill.type === "lifesteal"
              ? 0.3
              : actor.charId === "secret_jinwoo_monarch"
              ? 0.25
              : actor.charId === "beru" || actor.charId === "secret_bellion"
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
          const lethalActor =
            allowPermadeath && !actor.isPlayer && actor.side === "ally" && actor.currentHp <= 0;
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
              lethalActor ? " [ตายถาวร!]" : ""
            }`
          });
        }
      });
    }
  }

  const deadAllies = allowPermadeath
    ? team.filter((a) => !a.isPlayer && a.currentHp <= 0)
    : [];
  const win = enemies.every((e) => e.currentHp <= 0);
  const mapUnit = (u) => ({
    instanceId: u.instanceId,
    isPlayer: Boolean(u.isPlayer),
    name: u.name,
    rarity: u.rarity,
    role: u.role,
    theme: u.theme,
    maxHp: u.maxHp,
    shield: u.shield
  });

  return {
    win,
    title,
    danger,
    allowPermadeath,
    deadHunterIds: deadAllies.map((a) => a.hunterId),
    deadHunterNames: deadAllies.map((a) => a.name),
    initialAllies: team.map(mapUnit),
    initialEnemies: enemies.map(mapUnit),
    events
  };
}

function grantExpAndRank(s, expGain) {
  s.exp += expGain;
  while (s.exp >= s.level * 100) {
    s.exp -= s.level * 100;
    s.level++;
    s.hunters.forEach((h) => {
      h.level = (h.level || 1) + 1;
    });
    s.rank =
      s.level >= 35
        ? "SSS"
        : s.level >= 25
        ? "S"
        : s.level >= 18
        ? "A"
        : s.level >= 10
        ? "B"
        : s.level >= 5
        ? "C"
        : s.level >= 3
        ? "D"
        : "E";
  }
}

app.post("/api/dungeon/clear", requireAuth, (req, res) => {
  try {
    const requestedIdx =
      req.body && req.body.gateIndex !== undefined && req.body.gateIndex !== null
        ? Number(req.body.gateIndex)
        : null;
    const repeatMode = Boolean(req.body && req.body.repeatMode);

    const out = loadAndSave(req.session.user.id, (s) => {
      if (requestedIdx !== null && Number.isInteger(requestedIdx)) {
        if (requestedIdx < 0 || requestedIdx >= GATE_TIERS.length) {
          throw new Error("แรงก์เกตไม่ถูกต้อง");
        }
        s.gateIndex = requestedIdx;
      }
      const gateInfo = getGateInfo(s.gateIndex);

      const battle = simulateBattle(s, {
        title: gateInfo.title,
        danger: gateInfo.danger,
        mult: gateInfo.mult,
        allowPermadeath: true,
        enemyLabel: `อสูรเกต ${gateInfo.rank}`
      });

      if (battle.deadHunterIds.length > 0) {
        const deadSet = new Set(battle.deadHunterIds);
        s.hunters = s.hunters.filter((h) => !deadSet.has(h.id));
        s.team = s.team.filter((tid) => !deadSet.has(tid));
        s.deadCount = (s.deadCount || 0) + battle.deadHunterIds.length;
      }

      let reward = { gold: 0, exp: 0, gems: 0 };
      if (battle.win) {
        s.gatesCleared = (s.gatesCleared || 0) + 1;
        reward = {
          gold: gateInfo.goldBase,
          exp: gateInfo.expBase,
          gems: gateInfo.gemBase
        };
        s.gold += reward.gold;
        s.gems += reward.gems;
        s.materials.mat_shadow_shard = (Number(s.materials.mat_shadow_shard) || 0) + 1;
        grantExpAndRank(s, reward.exp);
        if (!repeatMode && s.gateIndex < GATE_TIERS.length - 1) {
          s.gateIndex++;
        }
      }

      return { win: battle.win, battle, reward, gate: gateInfo, repeatMode };
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/story/clear", requireAuth, (req, res) => {
  try {
    const requestedIdx =
      req.body && req.body.storyIndex !== undefined && req.body.storyIndex !== null
        ? Number(req.body.storyIndex)
        : null;
    const repeatMode = Boolean(req.body && req.body.repeatMode);

    const out = loadAndSave(req.session.user.id, (s) => {
      if (requestedIdx !== null && Number.isInteger(requestedIdx)) {
        if (requestedIdx < 0 || requestedIdx >= STORY_CHAPTERS.length) {
          throw new Error("บทสตอรี่ไม่ถูกต้อง");
        }
        s.storyIndex = requestedIdx;
      }
      const st = getStoryInfo(s.storyIndex);

      const battle = simulateBattle(s, {
        title: `${st.chapter}: ${st.title}`,
        danger: st.danger,
        mult: st.mult,
        allowPermadeath: true,
        enemyLabel: st.enemyLabel
      });

      if (battle.deadHunterIds.length > 0) {
        const deadSet = new Set(battle.deadHunterIds);
        s.hunters = s.hunters.filter((h) => !deadSet.has(h.id));
        s.team = s.team.filter((tid) => !deadSet.has(tid));
        s.deadCount = (s.deadCount || 0) + battle.deadHunterIds.length;
      }

      let reward = { gold: 0, exp: 0, gems: 0 };
      if (battle.win) {
        s.storyCleared = (s.storyCleared || 0) + 1;
        reward = { gold: st.goldBase, exp: st.expBase, gems: st.gemBase };
        s.gold += reward.gold;
        s.gems += reward.gems;
        s.potions.potion_exp_sm = (Number(s.potions.potion_exp_sm) || 0) + 1;
        grantExpAndRank(s, reward.exp);
        if (!repeatMode && s.storyIndex < STORY_CHAPTERS.length - 1) {
          s.storyIndex++;
        }
      }

      return { win: battle.win, battle, reward, story: st, repeatMode };
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/tower/clear", requireAuth, (req, res) => {
  try {
    const out = loadAndSave(req.session.user.id, (s) => {
      const floor = Math.max(1, Math.min(100, Number(s.towerFloor) || 1));
      const mult = Number((1.15 + (floor - 1) * 0.14).toFixed(2));
      const isBossFloor = floor % 5 === 0;

      const battle = simulateBattle(s, {
        title: `Demon Castle Tower · ชั้นที่ ${floor}${isBossFloor ? " (BOSS)" : ""}`,
        danger: "ENDLESS TOWER · NO PERMADEATH",
        mult,
        allowPermadeath: false,
        enemyLabel: isBossFloor ? `ผู้เฝ้าชั้นที่ ${floor}` : `อสูรหอคอยชั้น ${floor}`
      });

      let reward = { gold: 0, exp: 0, gems: 0 };
      if (battle.win) {
        reward = {
          gold: 160 + floor * 38,
          exp: 40 + floor * 9,
          gems: isBossFloor ? 25 + Math.floor(floor / 5) * 3 : 6 + Math.floor(floor / 10)
        };
        s.gold += reward.gold;
        s.gems += reward.gems;
        s.materials.mat_shadow_shard = (Number(s.materials.mat_shadow_shard) || 0) + 1;
        if (isBossFloor) {
          s.materials.mat_mana_core = (Number(s.materials.mat_mana_core) || 0) + 1;
          s.potions.potion_exp_lg = (Number(s.potions.potion_exp_lg) || 0) + 1;
        }
        grantExpAndRank(s, reward.exp);
        if (s.towerFloor < 100) {
          s.towerFloor = floor + 1;
        }
      }

      return { win: battle.win, battle, reward, clearedFloor: floor, isBossFloor };
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/daily-dungeon/run", requireAuth, (req, res) => {
  try {
    const out = loadAndSave(req.session.user.id, (s) => {
      if (s.dailyDungeonDate !== todayKey()) {
        s.dailyDungeonDate = todayKey();
        s.dailyDungeonRunsLeft = 3;
      }
      if (s.dailyDungeonRunsLeft <= 0) {
        throw new Error("ใช้โควต้าดันเจี้ยนรายวันครบแล้ว (หรือซื้อบัตรรีเซ็ตในร้านค้า)");
      }
      s.dailyDungeonRunsLeft--;

      const battle = simulateBattle(s, {
        title: "Daily Dungeon · หอคอยผลึกมานา",
        danger: "DAILY · HARD",
        mult: 1.9,
        allowPermadeath: true,
        enemyLabel: "ผู้พิทักษ์ดันเจี้ยน"
      });

      if (battle.deadHunterIds.length > 0) {
        const deadSet = new Set(battle.deadHunterIds);
        s.hunters = s.hunters.filter((h) => !deadSet.has(h.id));
        s.team = s.team.filter((tid) => !deadSet.has(tid));
        s.deadCount = (s.deadCount || 0) + battle.deadHunterIds.length;
      }

      let reward = { gold: 0, exp: 0, gems: 0 };
      let droppedEquip = null;
      if (battle.win) {
        reward = { gold: 340, exp: 80, gems: 18 };
        s.gold += reward.gold;
        s.gems += reward.gems;
        s.potions.potion_exp_lg = (Number(s.potions.potion_exp_lg) || 0) + 1;
        s.materials.mat_mana_core = (Number(s.materials.mat_mana_core) || 0) + 1;
        grantExpAndRank(s, reward.exp);
        droppedEquip = rollEquipment();
        s.inventory.push(droppedEquip);
      }

      return { win: battle.win, battle, reward, droppedEquip };
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/arena/fight", requireAuth, (req, res) => {
  try {
    const tier = Math.max(1, Math.min(5, Number(req.body.tier) || 1));
    const out = loadAndSave(req.session.user.id, (s) => {
      const battle = simulateBattle(s, {
        title: `Arena PvP · Bracket ${tier}`,
        danger: "NO PERMADEATH",
        mult: 1.1 + tier * 0.68,
        allowPermadeath: false,
        enemyLabel: `Rival Hunter #${tier}`
      });
      let reward = { gold: 0, exp: 0, gems: 0 };
      if (battle.win) {
        s.arenaWins = (s.arenaWins || 0) + 1;
        reward = { gold: 220 * tier, exp: 55 * tier, gems: 8 * tier };
        s.gold += reward.gold;
        s.gems += reward.gems;
        grantExpAndRank(s, reward.exp);
      }
      return { win: battle.win, battle, reward };
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.get("*", (req, res) =>
  res.sendFile(path.join(__dirname, "public", "index.html"))
);

server.listen(PORT, () =>
  console.log(`SHADOW HUNTER running on http://localhost:${PORT}`)
);
