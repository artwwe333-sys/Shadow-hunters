const GameFeatures = {
    getAfkStatus() {
        if (!save || !save.lastAfkTime) return { minutes: 0, gold: 0, exp: 0 };
        const diffMinutes = Math.floor((Date.now() - Number(save.lastAfkTime)) / 60000);
        if (diffMinutes < 1) return { minutes: 0, gold: 0, exp: 0 };

        const cappedMinutes = Math.min(diffMinutes, 720);
        const mult = Math.max(1, (Number(save.gateIndex) || 0) + 1);
        return {
            minutes: cappedMinutes,
            gold: cappedMinutes * (25 * mult),
            exp: cappedMinutes * (15 * mult)
        };
    },

    async claimAfkRewards() {
        try {
            const d = await api("/api/afk/claim", { method: "POST", body: "{}" });
            save = d.save;
            if (typeof render === "function") render();
            toast(`⏳ รับรางวัล AFK (${d.minutes} นาที): +${fmtNum(d.goldGain)}G · +${fmtNum(d.expGain)} EXP`);
        } catch (e) {
            toast(e.message);
        }
    },

    async reviveHunter() {
        try {
            const d = await api("/api/hunter/revive", { method: "POST", body: "{}" });
            save = d.save;
            if (typeof render === "function") render();
            toast(`✨ ชุบชีวิต [${d.revived.rarity}] ${d.revived.name} สำเร็จ!`);
        } catch (e) {
            toast(e.message);
        }
    },

    async attackGuildBoss() {
        try {
            const d = await api("/api/guild/boss", { method: "POST", body: "{}" });
            save = d.save;
            guildInfo = d.guild;
            if (typeof render === "function") render();
            toast(`🐉 ตีบอสกิลด์ทำดาเมจ ${fmtNum(d.damage)}! รับ +${fmtNum(d.goldGain)}G · +${fmtNum(d.gemGain)} Gems`);
        } catch (e) {
            toast(e.message);
        }
    }
};
