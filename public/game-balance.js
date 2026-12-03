// game-balance.js - ระบบสมดุลเกมและตัวคูณพลัง
const GameBalance = {
    // 1. คำนวณพลังแนะนำของด่าน (แก้เกมตันเร็ว)
    getGatePower(stage) {
        return Math.floor(170 * Math.pow(1.65, stage - 1));
    },
    getTowerPower(floor) {
        return Math.floor(180 * Math.pow(1.18, floor - 1) + (floor * 50));
    },
    getStoryPower(chapter) {
        return Math.floor(220 * Math.pow(2.4, chapter - 1));
    },

    // 2. คำนวณราคาอัปเลเวล และ อัปดาว
    getLevelUpCost(currentLv) {
        return Math.floor(50 * Math.pow(Math.max(1, Number(currentLv) || 1), 1.5));
    },
    getEnhanceRate(currentPlus) {
        const plus = Math.max(0, Number(currentPlus) || 0);
        if (plus < 5) return { rate: 100, breakChance: 0 };
        if (plus < 10) return { rate: 65 - ((plus - 5) * 6), breakChance: 20 };
        return { rate: Math.max(5, 30 - ((plus - 10) * 5)), breakChance: 50 };
    },

    // ตัวคูณสเตตัสอุปกรณ์ตามระดับตีบวก (+plus) ที่ app.js เรียกใช้
    getEquipPlusMultiplier(plus) {
        const p = Math.max(0, Number(plus) || 0);
        return 1 + p * 0.16;
    },

    // ตัวคูณเลเวลและดาวฮันเตอร์ที่ app.js เรียกใช้
    getLevelMultiplier(level) {
        const lv = Math.max(1, Number(level) || 1);
        return 1 + (lv - 1) * 0.17;
    },
    getStarMultiplier(stars) {
        const st = Math.max(1, Number(stars) || 1);
        return 1 + (st - 1) * 0.18;
    },

    // 3. ระบบ Team Synergy (จัดทีมตามสายอาชีพได้บัฟเพิ่ม)
    calculateSynergy(activeSquad = []) {
        let bonusPercent = 0;
        let activeBuffs = [];
        const classes = activeSquad.map(c => c.class || c.role).filter(Boolean);

        const count = (cls) => classes.filter(c => c === cls).length;

        if (count('นักรบ') >= 2) {
            bonusPercent += 10;
            activeBuffs.push("จิตวิญญาณนักรบ (ATK +10%)");
        }
        if (count('แทงก์') >= 1 && count('ฮีลเลอร์') >= 1) {
            bonusPercent += 15;
            activeBuffs.push("ปราการอมตะ (HP/DEF +15%)");
        }
        if (new Set(classes).size === 5) {
            bonusPercent += 25;
            activeBuffs.push("ทีมสมดุลสมบูรณ์ (All Stats +25%)");
        }

        return { bonusPercent, activeBuffs };
    },

    // 4. ระบบสมุดภาพสะสม (Codex) - ปลดล็อกตัวละครแล้วได้พลังถาวรทั้งไอดี
    calculateCodexBonus(unlockedHeroIds = []) {
        return (Array.isArray(unlockedHeroIds) ? unlockedHeroIds.length : 0) * 0.5;
    },

    // ตัวคูณพลังรวมจากสมุดภาพที่ app.js เรียกใช้
    calculateCodexMultiplier(hunters = []) {
        const uniqueIds = new Set(
            (Array.isArray(hunters) ? hunters : [])
                .map(h => h.charId || h.id)
                .filter(Boolean)
        );
        const bonusPercent = this.calculateCodexBonus([...uniqueIds]);
        return 1 + bonusPercent / 100;
    }
};
