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
        return Math.floor(50 * Math.pow(currentLv, 1.5));
    },
    getEnhanceRate(currentPlus) {
        if (currentPlus < 5) return { rate: 100, breakChance: 0 };
        if (currentPlus < 10) return { rate: 65 - ((currentPlus - 5) * 6), breakChance: 20 };
        return { rate: Math.max(5, 30 - ((currentPlus - 10) * 5)), breakChance: 50 };
    },

    // 3. ระบบ Team Synergy (จัดทีมตามสายอาชีพได้บัฟเพิ่ม)
    calculateSynergy(activeSquad) {
        let bonusPercent = 0;
        let activeBuffs = [];
        const classes = activeSquad.map(c => c.class);
        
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
    calculateCodexBonus(unlockedHeroIds) {
        // ได้พลังเพิ่ม 0.5% ต่อตัวละครที่เคยสุ่มเจอ
        return unlockedHeroIds.length * 0.5;
    }
};
