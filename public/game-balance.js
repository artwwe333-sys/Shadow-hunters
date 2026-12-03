const GameBalance = {
    getGatePower(stage) {
        return Math.floor(170 * Math.pow(1.42, Math.max(0, stage - 1)));
    },
    getTowerPower(floor) {
        const f = Math.max(1, Number(floor) || 1);
        return Math.floor(180 * Math.pow(1.16, f - 1) + f * 60);
    },
    getStoryPower(chapter) {
        return Math.floor(220 * Math.pow(1.75, Math.max(0, chapter - 1)));
    },
    getEquipPlusMultiplier(plus) {
        const p = Math.max(0, Number(plus) || 0);
        return 1 + p * 0.15 + Math.pow(p, 1.6) * 0.04;
    },
    getLevelMultiplier(level) {
        const lv = Math.max(1, Number(level) || 1);
        return Math.pow(1.14, lv - 1);
    },
    getStarMultiplier(stars) {
        const st = Math.max(1, Number(stars) || 1);
        return Math.pow(1.25, st - 1);
    },
    calculateTeamSynergy(activeSquad = []) {
        let bonusPercent = 0;
        let activeBuffs = [];
        const roles = activeSquad.map((c) => c.class || c.role).filter(Boolean);
        const count = (cls) => roles.filter((c) => c === cls).length;

        if (count("นักรบ") >= 2) {
            bonusPercent += 10;
            activeBuffs.push("จิตวิญญาณนักรบ (+10%)");
        }
        if (count("แทงก์") >= 1 && count("ฮีลเลอร์") >= 1) {
            bonusPercent += 15;
            activeBuffs.push("ปราการอมตะ (+15%)");
        }
        if (count("นักฆ่า") >= 2) {
            bonusPercent += 12;
            activeBuffs.push("เงาสังหาร (+12%)");
        }
        if (new Set(roles).size >= 4) {
            bonusPercent += 20;
            activeBuffs.push("ทีมสมดุลสมบูรณ์ (+20%)");
        }
        return { bonus: 1 + bonusPercent / 100, bonusPercent, activeBuffs };
    },
    calculateCodexMultiplier(hunters = []) {
        const uniqueIds = new Set(
            (Array.isArray(hunters) ? hunters : [])
                .map((h) => h.charId || h.id)
                .filter(Boolean)
        );
        return 1 + uniqueIds.size * 0.005;
    }
};
