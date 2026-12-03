// game-balance.js - ระบบสมดุลเกมและตัวคูณพลัง
const GameBalance = {
  // 1. สูตรค่าพลังด่าน & หอคอย
  getGatePower(stage) {
    const s = Math.max(1, Number(stage) || 1);
    return Math.floor(170 * Math.pow(1.65, s - 1));
  },
  getTowerPower(floor) {
    const f = Math.max(1, Number(floor) || 1);
    return Math.floor(180 * Math.pow(1.18, f - 1) + (f * 50));
  },
  getStoryPower(chapter) {
    const c = Math.max(1, Number(chapter) || 1);
    return Math.floor(220 * Math.pow(2.4, c - 1));
  },

  // 2. ราคาอัปเลเวล & ตีบวกอุปกรณ์ (+0..+5 / +6..+10 / +11..+15)
  getLevelUpCost(currentLv) {
    const lv = Math.max(1, Number(currentLv) || 1);
    return Math.floor(50 * Math.pow(lv, 1.5));
  },
  getEnhanceRate(currentPlus) {
    const plus = Math.max(0, Number(currentPlus) || 0);
    if (plus <= 5) {
      return { rate: 100, breakChance: 0, failMode: "SAFE" };
    }
    if (plus <= 10) {
      const rate = Math.max(35, Math.round(60 - ((plus - 6) * (25 / 4))));
      return { rate, breakChance: 0, failMode: "DOWNGRADE_1" };
    }
    const clamped = Math.min(15, plus);
    const rate = Math.max(10, Math.round(25 - ((clamped - 11) * (15 / 4))));
    return { rate, breakChance: 40, failMode: "BREAK_OR_SAFE" };
  },

  getEquipPlusMultiplier(plus) {
    const p = Math.max(0, Number(plus) || 0);
    return 1 + p * 0.16;
  },
  getLevelMultiplier(level) {
    const lv = Math.max(1, Number(level) || 1);
    return 1 + (lv - 1) * 0.17;
  },
  getStarMultiplier(stars) {
    const st = Math.max(1, Number(stars) || 1);
    return 1 + (st - 1) * 0.18;
  },

  // 3. Team Synergy
  calculateSynergy(activeSquad = []) {
    let bonusPercent = 0;
    const activeBuffs = [];
    const classes = activeSquad.map((c) => c.class || c.role).filter(Boolean);
    const count = (cls) => classes.filter((c) => c === cls).length;

    if (count("นักรบ") >= 2) {
      bonusPercent += 10;
      activeBuffs.push("จิตวิญญาณนักรบ (ATK +10%)");
    }
    if (count("แทงก์") >= 1 && count("ฮีลเลอร์") >= 1) {
      bonusPercent += 15;
      activeBuffs.push("ปราการอมตะ (HP/DEF +15%)");
    }
    if (new Set(classes).size === 5) {
      bonusPercent += 25;
      activeBuffs.push("ทีมสมดุลสมบูรณ์ (All Stats +25%)");
    }

    return { bonusPercent, activeBuffs };
  },

  // 4. Codex Bonus
  calculateCodexBonus(unlockedHeroIds = []) {
    return (Array.isArray(unlockedHeroIds) ? unlockedHeroIds.length : 0) * 0.5;
  },
  calculateCodexMultiplier(hunters = []) {
    const uniqueIds = new Set(
      (Array.isArray(hunters) ? hunters : [])
        .map((h) => h.charId || h.id)
        .filter(Boolean)
    );
    const bonusPercent = this.calculateCodexBonus([...uniqueIds]);
    return 1 + bonusPercent / 100;
  }
};
