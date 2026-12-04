// game-balance.js — สมดุลระยะยาวแบบไร้เพดาน (10-Year Scaling)
const GameBalance = {
  // ย่อตัวเลขหลักล้าน-ล้านล้านให้อ่านง่ายใน UI
  formatCompact(num) {
    const n = Number(num) || 0;
    if (n < 1e4) return Math.floor(n).toLocaleString();
    const units = ["", "K", "M", "B", "T", "Qa", "Qi", "Sx", "Sp"];
    const tier = Math.min(units.length - 1, Math.floor(Math.log10(Math.abs(n)) / 3));
    return (n / Math.pow(1000, tier)).toFixed(2) + units[tier];
  },

  // พลังแนะนำของเกต (รองรับ World Tier ไม่จำกัด)
  getGatePower(stage, worldTier = 0) {
    const base = 170 * Math.pow(1.14, Math.max(0, stage - 1));
    const tierMult = Math.pow(12, worldTier);
    return Math.floor(base * tierMult);
  },

  // หอคอยไร้ที่สิ้นสุด (ไต่ได้เป็นหมื่นชั้น)
  getTowerPower(floor) {
    return Math.floor(180 * Math.pow(1.08, floor - 1) + floor * 120);
  },

  // ราคาอัปเลเวลแบบ Smooth Scaling
  getLevelUpCost(currentLv, rebirthCount = 0) {
    const lv = Math.max(1, Number(currentLv) || 1);
    const rbMult = Math.pow(2.5, rebirthCount);
    return Math.floor(60 * Math.pow(lv, 1.38) * rbMult);
  },

  // ตัวคูณพลังจากการจุติ (Rebirth)
  getRebirthMultiplier(rebirthCount = 0) {
    return Math.pow(1.85, Math.max(0, rebirthCount));
  },

  // ตีบวกแบบปลอดภัยขึ้น (+0..+10 ไม่แตก, +11 ขึ้นไปลดระดับแทนการหาย)
  getEnhanceRule(currentPlus) {
    const p = Math.max(0, Number(currentPlus) || 0);
    if (p < 10) {
      return { rate: Math.max(0.45, 1 - p * 0.05), downgradeChance: 0, cost: (p + 1) * 200 };
    }
    return {
      rate: Math.max(0.08, 0.45 - (p - 10) * 0.025),
      downgradeChance: 0.35,
      cost: Math.floor(2000 * Math.pow(1.22, p - 10))
    };
  },

  getEquipPlusMultiplier(plus) {
    return 1 + Math.max(0, Number(plus) || 0) * 0.18;
  },

  getLevelMultiplier(level) {
    return 1 + (Math.max(1, Number(level) || 1) - 1) * 0.16;
  },

  getStarMultiplier(stars) {
    return 1 + (Math.max(1, Number(stars) || 1) - 1) * 0.22;
  },

  // Synergy ทีม (จัดทีมครบ 5 สายได้บัฟใหญ่)
  calculateSynergy(activeSquad = []) {
    let bonusPercent = 0;
    const buffs = [];
    const classes = activeSquad.map((c) => c.role || c.className).filter(Boolean);
    const count = (cls) => classes.filter((c) => c === cls).length;

    if (count("นักรบ") >= 2) { bonusPercent += 12; buffs.push("จิตวิญญาณนักรบ +12%"); }
    if (count("แทงก์") >= 1 && count("ฮีลเลอร์") >= 1) { bonusPercent += 18; buffs.push("ปราการอมตะ +18%"); }
    if (new Set(classes).size >= 5) { bonusPercent += 30; buffs.push("สมดุล 5 จักรพรรดิ +30%"); }
    return { bonusPercent, activeBuffs: buffs };
  },

  calculateCodexMultiplier(hunters = []) {
    const unique = new Set((hunters || []).map((h) => h.charId || h.id).filter(Boolean));
    return 1 + unique.size * 0.01; // ตัวละ +1% ถาวรทั้งไอดี
  }
};
