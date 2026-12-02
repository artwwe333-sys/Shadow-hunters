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
CREATE TABLE IF NOT EXISTS guilds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  leader_id INTEGER NOT NULL,
  level INTEGER NOT NULL DEFAULT 1,
  exp INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS guild_members (
  user_id INTEGER PRIMARY KEY,
  guild_id INTEGER NOT NULL,
  role TEXT NOT NULL DEFAULT 'MEMBER',
  FOREIGN KEY(guild_id) REFERENCES guilds(id) ON DELETE CASCADE
);
`);

function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

const RARITY_SELL_GOLD = {
  R: 85,
  SR: 210,
  SSR: 520,
  UR: 1150,
  SECRET: 2500
};

const EQUIP_SELL_GOLD = {
  R: 75,
  SR: 190,
  SSR: 480,
  UR: 1100
};

const POTION_CATALOG = [
  { itemId: "potion_exp_sm", name: "โพชั่นฝึกฝนขนาดเล็ก", desc: "เพิ่มเลเวลฮันเตอร์ +1 Lv ทันที", lvGain: 1, sellGold: 60 },
  { itemId: "potion_exp_lg", name: "โพชั่นฝึกฝนขนาดใหญ่", desc: "เพิ่มเลเวลฮันเตอร์ +3 Lv ทันที", lvGain: 3, sellGold: 165 }
];

const MATERIAL_CATALOG = [
  { itemId: "mat_shadow_shard", name: "เศษเงาบริสุทธิ์", desc: "วัตถุดิบจากมิติเงา แปรรูปเป็น 120 Gold ได้", goldValue: 120 },
  { itemId: "mat_mana_core", name: "แกนผลึกมานา", desc: "วัตถุดิบหายาก แปรรูปเป็น 280 Gold ได้", goldValue: 280 }
];

const CLASS_SKILLS = {
  "นักรบ": [
    { id: "cleave", name: "Cleave", type: "damage", mult: 1.4, desc: "ฟันรุนแรง 140% ATK" },
    { id: "armor_break", name: "Armor Break", type: "debuff_dmg", mult: 1.2, desc: "ดาเมจ 120% และลด DEF เป้าหมาย 25%" },
    { id: "mutilate", name: "Mutilate", type: "damage", mult: 1.5, desc: "ฟันต่อเนื่อง 150% ATK" },
    { id: "battle_cry", name: "Battle Cry", type: "buff_atk", mult: 0.25, desc: "เพิ่ม ATK ตนเอง 25%" }
  ],
  "นักฆ่า": [
    { id: "vital_strike", name: "Vital Strike", type: "crit_dmg", mult: 1.45, critBonus: 0.45, desc: "ดาเมจ 145% โอกาสคริสูง" },
    { id: "shadow_step", name: "Shadow Step", type: "damage", mult: 1.35, desc: "พุ่งแทง 135% ATK" },
    { id: "bloodlust", name: "Bloodlust", type: "lifesteal", mult: 1.3, desc: "ดาเมจ 130% ดูดเลือด 30%" },
    { id: "ambush", name: "Ambush", type: "crit_dmg", mult: 1.6, critBonus: 0.3, desc: "ลอบโจมตี 160% ATK" }
  ],
  "แทงก์": [
    { id: "shield_bash", name: "Shield Bash", type: "def_dmg", mult: 1.55, desc: "ดาเมจ 155% จาก DEF" },
    { id: "iron_wall", name: "Iron Wall", type: "shield", mult: 0.32, desc: "สร้างโล่ 32% HP สูงสุด" },
    { id: "taunt", name: "Taunt", type: "shield", mult: 0.24, desc: "สร้างโล่ 24% HP" },
    { id: "heavy_slam", name: "Heavy Slam", type: "damage", mult: 1.2, desc: "ทุบเป้าหมาย 120% ATK" }
  ],
  "จอมเวท": [
    { id: "dragon_flame", name: "Dragon Flame", type: "aoe", mult: 1.1, desc: "โจมตีศัตรูทั้งหมด 110% ATK" },
    { id: "mana_drain", name: "Mana Drain", type: "lifesteal", mult: 1.25, desc: "ดาเมจเวท 125% ดูดเลือด 35%" },
    { id: "gravity_prison", name: "Gravity Prison", type: "debuff_dmg", mult: 1.2, desc: "ดาเมจเวท 120% ลด DEF เป้าหมาย" },
    { id: "arcane_blast", name: "Arcane Blast", type: "damage", mult: 1.55, desc: "ยิงอาคมเดี่ยว 155% ATK" }
  ],
  "ฮีลเลอร์": [
    { id: "healing_touch", name: "Healing Touch", type: "heal_single", mult: 1.45, desc: "ฮีลเพื่อน HP น้อยสุด 145% ATK" },
    { id: "group_blessing", name: "Group Blessing", type: "heal_all", mult: 0.8, desc: "ฮีลทั้งทีม 80% ATK" },
    { id: "purify_shield", name: "Purify & Shield", type: "shield_all", mult: 0.28, desc: "มอบโล่ให้ทั้งทีม 28% ATK" },
    { id: "vital_surge", name: "Vital Surge", type: "heal_single", mult: 1.8, desc: "ฮีลฉุกเฉิน 180% ATK" }
  ]
};

const CHARACTER_POOL = [
  { charId: "shadow_infantry", name: "ทหารเงา", rarity: "R", role: "นักรบ", theme: "shadow", stats: { hp: 125, atk: 26, def: 14, spd: 12 }, passive: { name: "Endless March", desc: "HP < 50% ดาเมจ +20%" } },
  { charId: "e_rank_hunter", name: "ฮันเตอร์แรงก์ E", rarity: "R", role: "แทงก์", theme: "hunter_e", stats: { hp: 145, atk: 21, def: 18, spd: 10 }, passive: { name: "Survival Instinct", desc: "ลดดาเมจแรก 35%" } },
  { charId: "goblin_scout", name: "กอบลินสอดแนม", rarity: "R", role: "นักฆ่า", theme: "goblin", stats: { hp: 110, atk: 28, def: 11, spd: 16 }, passive: { name: "Hit and Run", desc: "โอกาสคริติคอล +15%" } },
  { charId: "d_rank_healer", name: "ฮันเตอร์ฮีลแรงก์ D", rarity: "R", role: "ฮีลเลอร์", theme: "healer", stats: { hp: 130, atk: 24, def: 15, spd: 12 }, passive: { name: "Field Aid", desc: "ฮีลเป้า HP < 40% แรงขึ้น 20%" } },
  { charId: "kim_sangshik", name: "คิม ซังชิก", rarity: "SR", role: "แทงก์", theme: "hunter_e", stats: { hp: 200, atk: 35, def: 27, spd: 13 }, passive: { name: "Veteran's Resolve", desc: "เริ่มเกมมีโล่ 35 หน่วย" } },
  { charId: "hwang_dongsuk", name: "ฮวัง ดงซอก", rarity: "SR", role: "นักรบ", theme: "brute", stats: { hp: 210, atk: 44, def: 23, spd: 11 }, passive: { name: "Ruthless", desc: "ตีเป้าไม่เต็ม HP แรงขึ้น 20%" } },
  { charId: "shadow_knight", name: "อัศวินเงา", rarity: "SR", role: "นักรบ", theme: "shadow", stats: { hp: 195, atk: 42, def: 28, spd: 14 }, passive: { name: "Shadow Armor", desc: "รับดาเมจน้อยลง 15%" } },
  { charId: "lee_joohee", name: "อี จูฮี", rarity: "SR", role: "ฮีลเลอร์", theme: "healer", stats: { hp: 185, atk: 38, def: 23, spd: 15 }, passive: { name: "Cautious Healer", desc: "พลังฮีล +25%" } },
  { charId: "cha_haein", name: "ชา แฮอิน", rarity: "SSR", role: "นักฆ่า", theme: "cha", stats: { hp: 255, atk: 68, def: 32, spd: 24 }, passive: { name: "Sword Dancer", desc: "คริติคอลเจาะเกราะ 25%" } },
  { charId: "igris", name: "อิกริส", rarity: "SSR", role: "นักรบ", theme: "igris", stats: { hp: 275, atk: 70, def: 38, spd: 21 }, passive: { name: "Knight's Honor", desc: "ตีเป้า HP < 50% แรงขึ้น 35%" } },
  { charId: "beru", name: "เบลลอน", rarity: "SSR", role: "นักฆ่า", theme: "beru", stats: { hp: 265, atk: 74, def: 34, spd: 25 }, passive: { name: "Predator", desc: "ดูดเลือด 20% ทุกโจมตี" } },
  { charId: "tank_bear", name: "แทงค์", rarity: "SSR", role: "แทงก์", theme: "bear", stats: { hp: 340, atk: 50, def: 54, spd: 14 }, passive: { name: "Unbreakable Hide", desc: "สะท้อนดาเมจ 20%" } },
  { charId: "min_byunggu", name: "มิน บยองกู", rarity: "SSR", role: "ฮีลเลอร์", theme: "healer", stats: { hp: 260, atk: 58, def: 36, spd: 22 }, passive: { name: "Saint's Grace", desc: "ฮีลเพื่อนแล้วฮีลตัวเอง 25%" } },
  { charId: "sung_jinwoo_awakened", name: "ซอง จินอู (ผู้เล่น)", rarity: "UR", role: "นักฆ่า", theme: "jinwoo", stats: { hp: 400, atk: 100, def: 58, spd: 28 }, passive: { name: "System Awakening", desc: "ดูดเลือด 15% ทุกการโจมตี" } },
  { charId: "antares", name: "อันทเรส", rarity: "UR", role: "จอมเวท", theme: "dragon", stats: { hp: 420, atk: 106, def: 54, spd: 23 }, passive: { name: "Dragon's Fear", desc: "ลด DEF ศัตรู 20% ตั้งแต่ต้น" } },
  { charId: "min_byunggu_ur", name: "มิน บยองกู (ร่างเต็มพลัง)", rarity: "UR", role: "ฮีลเลอร์", theme: "healer_ur", stats: { hp: 380, atk: 88, def: 54, spd: 25 }, passive: { name: "Sanctuary of Light", desc: "ฮีลทั้งทีม 28 HP ทุกเทิร์น" } },
  { charId: "secret_jinwoo_monarch", name: "ซอง จินอู (ราชันแห่งเงา)", rarity: "SECRET", role: "นักฆ่า", theme: "jinwoo", stats: { hp: 500, atk: 132, def: 74, spd: 32 }, passive: { name: "Shadow Monarch's Authority", desc: "ดูดเลือด 25% และโจมตีคริติคอลแรงขึ้น" } },
  { charId: "secret_architect", name: "สถาปนิกแห่งวิหาร", rarity: "SECRET", role: "จอมเวท", theme: "dragon", stats: { hp: 480, atk: 138, def: 70, spd: 29 }, passive: { name: "Trial of the Architect", desc: "ลด DEF ศัตรู 25% และเวททรงพลัง" } },
  { charId: "secret_bellion", name: "เบลลอน (จอมพลเงาสูงสุด)", rarity: "SECRET", role: "นักรบ", theme: "beru", stats: { hp: 520, atk: 128, def: 80, spd: 30 }, passive: { name: "Marshal of Shadows", desc: "ดูดเลือด 20% และต้านทานดาเมจสูง" } }
];

const EQUIP_TEMPLATES = [
  { tplId: "kasaka_fang", name: "เขี้ยวพิษคาซาก้า", slot: "weapon", rarity: "R", stats: { hp: 15, atk: 16, def: 3 } },
  { tplId: "steel_plate", name: "เกราะเหล็กฮันเตอร์", slot: "armor", rarity: "R", stats: { hp: 55, atk: 3, def: 14 } },
  { tplId: "baruka_dagger", name: "กริชบารุก้า", slot: "weapon", rarity: "SR", stats: { hp: 25, atk: 32, def: 6 } },
  { tplId: "red_gate_mail", name: "ชุดเกราะเรดเกต", slot: "armor", rarity: "SR", stats: { hp: 100, atk: 8, def: 26 } },
  { tplId: "knight_killer", name: "ดาบปราบอัศวิน", slot: "weapon", rarity: "SSR", stats: { hp: 50, atk: 60, def: 12 } },
  { tplId: "shadow_vest", name: "เสื้อคลุมเงาพิทักษ์", slot: "armor", rarity: "SSR", stats: { hp: 170, atk: 15, def: 44 } },
  { tplId: "demon_king_dagger", name: "กริชราชันอสูร", slot: "weapon", rarity: "UR", stats: { hp: 90, atk: 98, def: 22 } },
  { tplId: "monarch_aegis", name: "เกราะราชันแห่งเงา", slot: "armor", rarity: "UR", stats: { hp: 265, atk: 26, def: 70 } }
];

const GATE_TIERS = [
  { rank: "E", title: "E-Rank Gate #1", subtitle: "ถ้ำกอบลินชายป่า", danger: "TIER 1 · NORMAL-HARD", recPower: 170, mult: 1.15, goldBase: 175, expBase: 45, gemBase: 6 },
  { rank: "E+", title: "E-Rank Gate #2", subtitle: "เหมืองแร่ร้าง", danger: "TIER 2 · NORMAL-HARD", recPower: 270, mult: 1.45, goldBase: 235, expBase: 60, gemBase: 7 },
  { rank: "D", title: "D-Rank Gate #3", subtitle: "สุสานโบราณ", danger: "TIER 3 · HARD", recPower: 420, mult: 1.82, goldBase: 320, expBase: 80, gemBase: 9 },
  { rank: "D+", title: "D-Rank Gate #4", subtitle: "ป่าหมาป่าเขี้ยวเงิน", danger: "TIER 4 · HARD", recPower: 610, mult: 2.25, goldBase: 420, expBase: 102, gemBase: 11 },
  { rank: "C", title: "C-Rank Gate #5", subtitle: "รังอสูรเงา", danger: "TIER 5 · VERY HARD", recPower: 870, mult: 2.8, goldBase: 540, expBase: 130, gemBase: 13 },
  { rank: "C+", title: "C-Rank Gate #6", subtitle: "หุบเขาหินผาอสูร", danger: "TIER 6 · VERY HARD", recPower: 1120, mult: 3.28, goldBase: 650, expBase: 155, gemBase: 15 },
  { rank: "B", title: "B-Rank Gate #7", subtitle: "ป้อมอัศวินมืด", danger: "TIER 7 · BRUTAL", recPower: 1430, mult: 3.85, goldBase: 790, expBase: 185, gemBase: 18 },
  { rank: "B+", title: "B-Rank Gate #8", subtitle: "วิหารต้องสาป", danger: "TIER 8 · BRUTAL", recPower: 1800, mult: 4.48, goldBase: 970, expBase: 225, gemBase: 21 },
  { rank: "A", title: "A-Rank Gate #9", subtitle: "หุบเหวมังกรเพลิง", danger: "TIER 9 · LETHAL", recPower: 2280, mult: 5.2, goldBase: 1200, expBase: 275, gemBase: 25 },
  { rank: "A+", title: "A-Rank Gate #10", subtitle: "ปราสาทเงาโลหิต", danger: "TIER 10 · LETHAL", recPower: 2800, mult: 6.0, goldBase: 1450, expBase: 325, gemBase: 29 },
  { rank: "S", title: "S-Rank / Red Gate #11", subtitle: "เกาะเจจู & มดยักษ์", danger: "TIER 11 · RED GATE", recPower: 3380, mult: 6.9, goldBase: 1750, expBase: 385, gemBase: 34 },
  { rank: "S+", title: "S-Rank Gate #12", subtitle: "เขตแดนมิติแตก", danger: "TIER 12 · RED GATE", recPower: 4050, mult: 7.9, goldBase: 2100, expBase: 455, gemBase: 40 },
  { rank: "SS", title: "SS-Rank Gate #13", subtitle: "หอคอยราชันอสูร", danger: "TIER 13 · APOCALYPSE", recPower: 4800, mult: 9.0, goldBase: 2500, expBase: 530, gemBase: 47 },
  { rank: "SSS", title: "SSS-Rank Monarch Gate #14", subtitle: "มิติราชันมังกร", danger: "TIER 14 · APOCALYPSE", recPower: 5600, mult: 10.25, goldBase: 3000, expBase: 620, gemBase: 55 }
];

const STORY_CHAPTERS = [
  { id: "story_1", chapter: "บทที่ 1", title: "วิหารคู่ขนานคาร์เทนอน (Cartenon Temple)", subtitle: "เผชิญหน้ารูปปั้นเทพเจ้าแห่งการลงทัณฑ์และกฏแห่งวิหาร", danger: "STORY · HARD", recPower: 220, mult: 1.35, goldBase: 260, expBase: 70, gemBase: 10, enemyLabel: "ผู้พิทักษ์วิหารคาร์เทนอน" },
  { id: "story_2", chapter: "บทที่ 2", title: "การตื่นรู้ของระบบ & โจ๊บเควสต์", subtitle: "ฝ่าดงอสูรเอาชีวิตรอดเพื่อปลดล็อกพลังเงา", danger: "STORY · HARD", recPower: 510, mult: 2.05, goldBase: 420, expBase: 110, gemBase: 14, enemyLabel: "อสูรเควสต์เปลี่ยนคลาส" },
  { id: "story_3", chapter: "บทที่ 3", title: "บัลลังก์แห่งคำสาป & อิกริสโลหิต", subtitle: "ดวลกับอัศวินผู้พิทักษ์บัลลังก์ในปราสาทเงา", danger: "STORY · VERY HARD", recPower: 1020, mult: 3.05, goldBase: 640, expBase: 165, gemBase: 20, enemyLabel: "อัศวินปราสาทเงา" },
  { id: "story_4", chapter: "บทที่ 4", title: "ปราสาทอสูรชั้นที่ 100 · ราชันปีศาจบารัน", subtitle: "ศึกชิงวิญญาณอสูรบนยอดหอคอยปราสาทอสูร", danger: "STORY · BRUTAL", recPower: 1850, mult: 4.45, goldBase: 1020, expBase: 245, gemBase: 28, enemyLabel: "สมุนราชันปีศาจบารัน" },
  { id: "story_5", chapter: "บทที่ 5", title: "ยุทธการเกาะเจจู · ราชามดเบลลอน", subtitle: "รวมพลฮันเตอร์แรงก์ S ปะทะราชามดแห่งเกาะเจจู", danger: "STORY · LETHAL", recPower: 3000, mult: 6.2, goldBase: 1620, expBase: 360, gemBase: 38, enemyLabel: "มดยักษ์เกาะเจจู" },
  { id: "story_6", chapter: "บทที่ 6", title: "สงครามราชัน · ราชันมังกรอันทเรส", subtitle: "บทสรุปสงครามระหว่างราชันแห่งความตายและราชันมังกร", danger: "STORY · FINAL BOSS", recPower: 4700, mult: 8.55, goldBase: 2650, expBase: 550, gemBase: 55, enemyLabel: "กองทัพราชันมังกร" }
];

const MISSION_TEMPLATES = [
  { id: "m_gate_1", title: "บุกเกตให้สำเร็จ 1 ครั้ง", desc: "เคลียร์เกตใดก็ได้ 1 ครั้ง", statKey: "gatesCleared", target: 1, rewardGold: 240, rewardGems: 15 },
  { id: "m_gate_5", title: "พิชิตเกตต่อเนื่อง 5 ครั้ง", desc: "เคลียร์เกตสะสมให้ครบ 5 ครั้ง", statKey: "gatesCleared", target: 5, rewardGold: 800, rewardGems: 45 },
  { id: "m_story_2", title: "เดินเรื่อง Solo Leveling 2 บท", desc: "เคลียร์ด่านสตอรี่ให้ครบ 2 บท", statKey: "storyCleared", target: 2, rewardGold: 600, rewardGems: 35 },
  { id: "m_summon_3", title: "อัญเชิญฮันเตอร์ 3 ครั้ง", desc: "ใช้แท่นอัญเชิญฮันเตอร์ให้ครบ 3 ครั้ง", statKey: "summonsDone", target: 3, rewardGold: 340, rewardGems: 25 },
  { id: "m_arena_2", title: "คว้าชัยใน Arena PvP 2 ครั้ง", desc: "ชนะการประลอง Arena ให้ครบ 2 ครั้ง", statKey: "arenaWins", target: 2, rewardGold: 450, rewardGems: 25 },
  { id: "m_lvup_2", title: "ฝึกฝนฮันเตอร์ 2 ครั้ง", desc: "อัพเลเวลฮันเตอร์สะสมให้ครบ 2 ครั้ง", statKey: "levelUpsDone", target: 2, rewardGold: 300, rewardGems: 18 }
];

const SHOP_ITEMS = [
  { id: "gem_pack_small", name: "ห่อผลึกมานา (45 Gems)", desc: "เพิ่ม 45 Gems ทันที", costGold: 220, gemsAdd: 45 },
  { id: "gem_pack_big", name: "หีบผลึกมานาใหญ่ (120 Gems)", desc: "เพิ่ม 120 Gems ทันที", costGold: 520, gemsAdd: 120 },
  { id: "daily_reset_ticket", name: "บัตรรีเซ็ตดันเจี้ยนรายวัน", desc: "คืนโควต้าดันเจี้ยนรายวัน +3 ครั้ง", costGold: 200, dailyRunsAdd: 3 },
  { id: "gear_chest_bundle", name: "กล่องสุ่มอุปกรณ์ด่วน", desc: "สุ่มอุปกรณ์ 1 ชิ้นทันทีโดยไม่ต้องใช้เพชร", costGold: 280, freeGearRoll: true }
];

const DAILY_LOGIN_REWARDS = [
  { day: 1, label: "วันที่ 1", gold: 280, gems: 35 },
  { day: 2, label: "วันที่ 2", gold: 480, gems: 50 },
  { day: 3, label: "วันที่ 3", gold: 700, gems: 70 },
  { day: 4, label: "วันที่ 4", gold: 1000, gems: 95 },
  { day: 5, label: "วันที่ 5", gold: 1600, gems: 150 }
];

function getEffectiveStats(h, inventory = []) {
  const base = h.stats || { hp: 125, atk: 26, def: 14, spd: 12 };
  const lvScale = 1 + ((h.level || 1) - 1) * 0.17;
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

function calcEquipScore(eq) {
  const st = eq?.stats || {};
  return Number(st.hp || 0) * 0.4 + Number(st.atk || 0) * 2.5 + Number(st.def || 0) * 1.5;
}

function calcTeamPower(s) {
  const active = (s.team || [])
    .map((id) => s.hunters.find((h) => h.id === id))
    .filter(Boolean);
  return active.reduce((sum, h) => sum + (h.power || calcHunterPower(h, s.inventory)), 0);
}

function createEquipmentInstance(tpl) {
  return {
    id: "eq_" + crypto.randomBytes(5).toString("hex"),
    tplId: tpl.tplId,
    name: tpl.name,
    slot: tpl.slot,
    rarity: tpl.rarity,
    stats: { ...tpl.stats }
  };
}

// กาชาอุปกรณ์: UR 5%, SSR 15%, SR 30%, R 50%
function rollEquipment() {
  const r = Math.random();
  const rarity = r < 0.05 ? "UR" : r < 0.20 ? "SSR" : r < 0.50 ? "SR" : "R";
  const pool = EQUIP_TEMPLATES.filter((x) => x.rarity === rarity);
  const tpl = pool[Math.floor(Math.random() * pool.length)] || EQUIP_TEMPLATES[0];
  return createEquipmentInstance(tpl);
}

// กาชาตัวละคร (แสดงเรทใน UI เฉพาะ R / SR / SSR / UR; SECRET ไม่แสดงเรท)
function rollCharacterSingle(s) {
  s.ssrPity = (Number(s.ssrPity) || 0) + 1;
  s.urPity = (Number(s.urPity) || 0) + 1;

  let rarity = "R";
  if (s.urPity >= 100) {
    rarity = "UR";
  } else if (s.ssrPity >= 50) {
    rarity = "SSR";
  } else {
    const r = Math.random();
    if (r < 0.01) rarity = "UR";
    else if (r < 0.06) rarity = "SSR";
    else if (r < 0.30) rarity = "SR";
    else rarity = "R";
  }

  if (rarity === "UR") {
    s.urPity = 0;
    s.ssrPity = 0;
  } else if (rarity === "SSR") {
    s.ssrPity = 0;
  }

  const pool = CHARACTER_POOL.filter((x) => x.rarity === rarity);
  const template = pool[Math.floor(Math.random() * pool.length)] || CHARACTER_POOL[0];
  return createHunterInstance(template);
}

function getGateInfo(gateIndex) {
  const idx = Math.max(0, Math.min(GATE_TIERS.length - 1, Number(gateIndex) || 0));
  return { ...GATE_TIERS[idx], gateIndex: idx };
}

function getStoryInfo(storyIndex) {
  const idx = Math.max(0, Math.min(STORY_CHAPTERS.length - 1, Number(storyIndex) || 0));
  return { ...STORY_CHAPTERS[idx], storyIndex: idx };
}

function createHunterInstance(template, customId = null) {
  const pool = CLASS_SKILLS[template.role] || CLASS_SKILLS["นักรบ"];
  const skills = [...pool].sort(() => 0.5 - Math.random()).slice(0, 2);
  const inst = {
    id: customId || "h_" + crypto.randomBytes(5).toString("hex"),
    charId: template.charId,
    name: template.name,
    rarity: template.rarity,
    role: template.role,
    theme: template.theme || "hunter_e",
    level: 1,
    equipped: { weapon: null, armor: null },
    stats: { ...template.stats },
    passive: { ...template.passive },
    skills
  };
  inst.power = calcHunterPower(inst, []);
  return inst;
}

function defaultSave() {
  const starter = createHunterInstance(CHARACTER_POOL[0], "hunter_001");
  const starterWeapon = createEquipmentInstance(EQUIP_TEMPLATES[0]);
  starter.equipped.weapon = starterWeapon.id;
  starter.power = calcHunterPower(starter, [starterWeapon]);
  return {
    level: 1,
    exp: 0,
    gold: 900,
    gems: 200,
    rank: "E",
    hunters: [starter],
    team: [starter.id],
    inventory: [starterWeapon],
    potions: {
      potion_exp_sm: 3,
      potion_exp_lg: 1
    },
    materials: {
      mat_shadow_shard: 3,
      mat_mana_core: 1
    },
    gateIndex: 0,
    storyIndex: 0,
    deadCount: 0,
    ssrPity: 0,
    urPity: 0,
    autoSellMode: "NONE",
    autoSellEquipMode: "NONE",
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
  if (!Array.isArray(s.hunters)) s.hunters = [];
  if (!Array.isArray(s.claimedMissions)) s.claimedMissions = [];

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
      armor: h.equipped?.armor || null
    };
    const item = {
      ...tpl,
      ...h,
      id: h.id || "h_" + i,
      level: Math.max(1, Number(h.level) || 1),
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

  s.gateIndex = Math.max(0, Math.min(GATE_TIERS.length - 1, Number(s.gateIndex) || 0));
  s.storyIndex = Math.max(0, Math.min(STORY_CHAPTERS.length - 1, Number(s.storyIndex) || 0));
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
    sellGoldMap: RARITY_SELL_GOLD,
    equipSellGoldMap: EQUIP_SELL_GOLD,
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
app.use(express.json({ limit: "128kb" }));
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
  const row = db.prepare("SELECT data FROM saves WHERE user_id=?").get(req.session.user.id);
  const s = normalizeSave(row ? JSON.parse(row.data) : null);
  s.teamPower = calcTeamPower(s);
  res.json({ save: s, ...getCatalogPayload(req.session.user.id) });
});

app.post("/api/team", requireAuth, (req, res) => {
  try {
    const out = loadAndSave(req.session.user.id, (s) => {
      const ids = Array.isArray(req.body.teamIds) ? req.body.teamIds.map(String) : [];
      const validIds = new Set(s.hunters.map((h) => h.id));
      const nextTeam = [...new Set(ids)].filter((x) => validIds.has(x)).slice(0, 4);
      if (nextTeam.length === 0) throw new Error("ต้องเลือกฮันเตอร์ลงทีมอย่างน้อย 1 ตัว");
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
      if (!s.hunters.length) throw new Error("ไม่มีฮันเตอร์ในบัญชี");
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

app.post("/api/hunter/sell", requireAuth, (req, res) => {
  try {
    const out = loadAndSave(req.session.user.id, (s) => {
      const hid = String(req.body.hunterId || "");
      const idx = s.hunters.findIndex((x) => x.id === hid);
      if (idx === -1) throw new Error("ไม่พบฮันเตอร์");
      if (s.hunters.length <= 1) {
        throw new Error("ไม่สามารถขายฮันเตอร์ตัวสุดท้ายในบัญชีได้");
      }
      const target = s.hunters[idx];
      const goldGain = RARITY_SELL_GOLD[target.rarity] || 85;
      s.hunters.splice(idx, 1);
      s.team = (s.team || []).filter((id) => id !== hid);
      if (s.team.length === 0 && s.hunters.length > 0) {
        s.team = [s.hunters[0].id];
      }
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
    if (!["NONE", "R", "R_SR"].includes(mode)) {
      throw new Error("โหมดออโต้ขายไม่ถูกต้อง");
    }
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
    if (!["NONE", "R", "R_SR"].includes(mode)) {
      throw new Error("โหมดออโต้ขายอุปกรณ์ไม่ถูกต้อง");
    }
    const out = loadAndSave(req.session.user.id, (s) => {
      s.autoSellEquipMode = mode;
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
      const inUse = s.hunters.some(
        (h) => h.equipped?.weapon === eid || h.equipped?.armor === eid
      );
      if (inUse) throw new Error("กรุณาถอดอุปกรณ์ออกก่อนขาย");
      const eq = s.inventory[idx];
      const goldGain = EQUIP_SELL_GOLD[eq.rarity] || 75;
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
      const h = s.hunters.find((x) => x.id === String(req.body.hunterId || ""));
      const eq = s.inventory.find((x) => x.id === String(req.body.equipId || ""));
      if (!h || !eq) throw new Error("ไม่พบฮันเตอร์หรืออุปกรณ์");
      h.equipped = h.equipped || { weapon: null, armor: null };
      if (h.equipped[eq.slot] === eq.id) {
        h.equipped[eq.slot] = null;
      } else {
        s.hunters.forEach((other) => {
          if (other.id !== h.id && other.equipped && other.equipped[eq.slot] === eq.id) {
            other.equipped[eq.slot] = null;
          }
        });
        h.equipped[eq.slot] = eq.id;
      }
      h.power = calcHunterPower(h, s.inventory);
      return { hunter: h };
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.post("/api/equip/auto", requireAuth, (req, res) => {
  try {
    const out = loadAndSave(req.session.user.id, (s) => {
      const h = s.hunters.find((x) => x.id === String(req.body.hunterId || ""));
      if (!h) throw new Error("ไม่พบฮันเตอร์");
      h.equipped = h.equipped || { weapon: null, armor: null };

      const usedByOthers = new Set();
      s.hunters.forEach((other) => {
        if (other.id !== h.id) {
          if (other.equipped?.weapon) usedByOthers.add(other.equipped.weapon);
          if (other.equipped?.armor) usedByOthers.add(other.equipped.armor);
        }
      });

      const pickBest = (slot) => {
        const candidates = s.inventory
          .filter((eq) => eq.slot === slot && !usedByOthers.has(eq.id))
          .sort((a, b) => calcEquipScore(b) - calcEquipScore(a));
        return candidates[0]?.id || null;
      };

      h.equipped.weapon = pickBest("weapon");
      h.equipped.armor = pickBest("armor");
      h.power = calcHunterPower(h, s.inventory);
      return { hunter: h };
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

// กาชาตัวละคร (1 / 10 / 50 / 100 ครั้ง)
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

        if (shouldAutoSell && s.hunters.length >= 1) {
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
  const orderedHunters = [
    ...s.team.map((tid) => s.hunters.find((h) => h.id === tid)).filter(Boolean),
    ...s.hunters.filter((h) => !s.team.includes(h.id))
  ].slice(0, 4);

  const team = orderedHunters.map((h, idx) => {
    const eff = getEffectiveStats(h, s.inventory);
    return {
      hunterId: h.id,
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

  const enemies = [
    {
      instanceId: "enemy_0",
      side: "enemy",
      charId: "mob",
      name: `${enemyLabel} Vanguard`,
      rarity: mult >= 4.5 ? "SR" : "R",
      role: "นักรบ",
      theme: mult >= 4.5 ? "shadow" : "goblin",
      maxHp: Math.round(130 * mult),
      currentHp: Math.round(130 * mult),
      shield: 0,
      atk: Math.round(22 * mult),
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
      maxHp: Math.round(205 * mult),
      currentHp: Math.round(205 * mult),
      shield: 0,
      atk: Math.round(29 * mult),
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
          allowPermadeath && target.side === "ally" && target.currentHp <= 0;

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
          } (${target.currentHp}/${target.maxHp})${lethalAlly ? " [ตายถาวร!]" : ""}`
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
            allowPermadeath && actor.side === "ally" && actor.currentHp <= 0;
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

  const deadAllies = allowPermadeath ? team.filter((a) => a.currentHp <= 0) : [];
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
      if (s.hunters.length === 0) {
        throw new Error("ไม่มีฮันเตอร์เหลืออยู่ กรุณาอัญเชิญฮันเตอร์ใหม่ก่อน");
      }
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
        if (s.team.length === 0 && s.hunters.length > 0) {
          s.team = [s.hunters[0].id];
        }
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
      if (s.hunters.length === 0) {
        throw new Error("ไม่มีฮันเตอร์เหลืออยู่ กรุณาอัญเชิญฮันเตอร์ใหม่ก่อน");
      }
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
        if (s.team.length === 0 && s.hunters.length > 0) {
          s.team = [s.hunters[0].id];
        }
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

app.post("/api/daily-dungeon/run", requireAuth, (req, res) => {
  try {
    const out = loadAndSave(req.session.user.id, (s) => {
      if (s.dailyDungeonDate !== todayKey()) {
        s.dailyDungeonDate = todayKey();
        s.dailyDungeonRunsLeft = 3;
      }
      if (s.hunters.length === 0) throw new Error("ไม่มีฮันเตอร์ในบัญชี");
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
        if (s.team.length === 0 && s.hunters.length > 0) s.team = [s.hunters[0].id];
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
      if (s.hunters.length === 0) throw new Error("ต้องมีฮันเตอร์อย่างน้อย 1 ตัว");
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
