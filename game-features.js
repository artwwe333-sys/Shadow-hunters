// game-features.js - ระบบเสริมเพื่อดึงดูดผู้เล่นระยะยาว
const GameFeatures = {
    // 1. ระบบแจก Starter Pack ทันทีที่เข้าเกมครั้งแรก
    initStarterPack(playerData) {
        if (!playerData) return;
        if (!playerData.hasClaimedStarter) {
            playerData.gold = (playerData.gold || 0) + 1500;
            playerData.gems = (playerData.gems || 0) + 300;
            playerData.items = playerData.items || {};
            playerData.items.reviveScroll = (playerData.items.reviveScroll || 0) + 2;
            playerData.hasClaimedStarter = true;
            playerData.lastAfkTime = Date.now();
            this.showNotification("🎁 ยินดีต้อนรับ! รับทุนเริ่มต้น 1,500G, 300 Gems และใบชุบชีวิต 2 ใบ!");
        }
    },

    // 2. ระบบฟาร์มแบบออฟไลน์ (AFK Rewards)
    checkAfkRewards(playerData) {
        if (!playerData) return { minutes: 0, gold: 0, exp: 0 };
        const now = Date.now();
        const lastTime = playerData.lastAfkTime || now;
        const diffMinutes = Math.floor((now - lastTime) / 60000);

        if (diffMinutes < 1) return { minutes: 0, gold: 0, exp: 0 };

        // สูงสุด 12 ชั่วโมง (720 นาที)
        const cappedMinutes = Math.min(diffMinutes, 720);
        const stageMultiplier = Math.max(1, Number(playerData.maxGateCleared) || (Number(playerData.gateIndex) || 0) + 1);

        const earnedGold = cappedMinutes * (15 * stageMultiplier);
        const earnedExp = cappedMinutes * (10 * stageMultiplier);

        return { minutes: cappedMinutes, gold: earnedGold, exp: earnedExp };
    },

    // เมธอดให้ app.js เรียกใช้งานได้โดยตรง (อิงตัวแปร save ใน scope ของหน้าเว็บ)
    getAfkStatus() {
        const source = typeof save !== "undefined" ? save : null;
        return this.checkAfkRewards(source);
    },

    claimAfkRewards(playerData) {
        const target = playerData || (typeof save !== "undefined" ? save : null);
        if (!target) return { minutes: 0, gold: 0, exp: 0 };
        const reward = this.checkAfkRewards(target);
        if (reward.minutes >= 1) {
            target.gold = (target.gold || 0) + reward.gold;
            target.exp = (target.exp || 0) + reward.exp;
            target.lastAfkTime = Date.now();
            this.showNotification(`⏳ รับรางวัล AFK (${reward.minutes} นาที): +${reward.gold.toLocaleString()} Gold, +${reward.exp.toLocaleString()} EXP`);
        } else {
            this.showNotification("⏳ ยังสะสมรางวัล AFK ไม่ครบ 1 นาที");
        }
        return reward;
    },

    // 3. ระบบใบชุบชีวิต (แก้ปัญหาตัว UR ตายถาวรแล้วผู้เล่นเลิกเล่น)
    reviveDeadHero(playerData, deadHero) {
        if (!playerData || !deadHero) return false;
        if ((playerData.items?.reviveScroll || 0) > 0) {
            playerData.items.reviveScroll -= 1;
            deadHero.isDead = false;
            this.showNotification(`✨ ชุบชีวิต ${deadHero.name} สำเร็จ! (คงเหลือใบชุบ ${playerData.items.reviveScroll} ใบ)`);
            return true;
        }
        this.showNotification("❌ ไม่มีใบชุบชีวิต! สามารถหาซื้อได้ที่ร้านค้าสมาคม");
        return false;
    },

    // 4. ระบบหยุด Auto Summon เมื่อได้ตัวแรร์
    shouldStopAutoSummon(pulledRank, stopSetting) {
        const rankValue = { "R": 1, "SR": 2, "SSR": 3, "UR": 4, "SECRET": 5 };
        return (rankValue[pulledRank] || 0) >= (rankValue[stopSetting] || 99);
    },

    // 5. ระบบบอสกิลด์รายวัน
    attackGuildBoss(playerData, guildData) {
        if (!playerData || !guildData) return;
        if ((playerData.guildBossAttempts || 0) <= 0) {
            return this.showNotification("❌ โควต้าตีบอสกิลด์วันนี้หมดแล้ว");
        }
        const power = Number(playerData.teamPower) || 100;
        const damage = Math.floor(power * (0.8 + Math.random() * 0.4));
        guildData.bossCurrentHp = Math.max(0, (guildData.bossCurrentHp || 0) - damage);
        playerData.guildBossAttempts -= 1;

        const guildCoinEarned = Math.floor(damage / 100) + 50;
        playerData.guildCoins = (playerData.guildCoins || 0) + guildCoinEarned;

        this.showNotification(`🐉 โจมตีบอสกิลด์ทำดาเมจ ${damage.toLocaleString()}! รับ ${guildCoinEarned} เหรียญกิลด์`);
    },

    showNotification(msg) {
        if (typeof toast === "function") {
            toast(msg);
        } else {
            console.log("[Notification]", msg);
        }
    }
};
