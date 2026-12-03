// game-features.js - ระบบเสริมเพื่อดึงดูดผู้เล่นระยะยาว
const GameFeatures = {
    // 1. ระบบแจก Starter Pack ทันทีที่เข้าเกมครั้งแรก
    initStarterPack(playerData) {
        if (!playerData.hasClaimedStarter) {
            playerData.gold += 1500; // พอสุ่ม 10 โรล + อัปตัว
            playerData.gems += 300;  // พอสุ่มอุปกรณ์/สกิล
            playerData.items = playerData.items || {};
            playerData.items.reviveScroll = 2; // แจกใบชุบชีวิต 2 ใบ
            playerData.hasClaimedStarter = true;
            playerData.lastAfkTime = Date.now();
            this.showNotification("🎁 ยินดีต้อนรับ! รับทุนเริ่มต้น 1,500G, 300 Gems และใบชุบชีวิต 2 ใบ!");
        }
    },

    // 2. ระบบฟาร์มแบบออฟไลน์ (AFK Rewards)
    checkAfkRewards(playerData) {
        const now = Date.now();
        const lastTime = playerData.lastAfkTime || now;
        const diffMinutes = Math.floor((now - lastTime) / 60000);
        
        if (diffMinutes < 1) return { minutes: 0, gold: 0, exp: 0 };

        // สูงสุด 12 ชั่วโมง (720 นาที)
        const cappedMinutes = Math.min(diffMinutes, 720);
        const stageMultiplier = playerData.maxGateCleared || 1;
        
        const earnedGold = cappedMinutes * (15 * stageMultiplier);
        const earnedExp = cappedMinutes * (10 * stageMultiplier);

        return { minutes: cappedMinutes, gold: earnedGold, exp: earnedExp };
    },

    claimAfkRewards(playerData) {
        const reward = this.checkAfkRewards(playerData);
        if (reward.minutes >= 1) {
            playerData.gold += reward.gold;
            playerData.exp += reward.exp;
            playerData.lastAfkTime = Date.now();
            this.showNotification(`⏳ รับรางวัล AFK (${reward.minutes} นาที): +${reward.gold} Gold, +${reward.exp} EXP`);
        }
    },

    // 3. ระบบใบชุบชีวิต (แก้ปัญหาตัว UR ตายถาวรแล้วผู้เล่นเลิกเล่น)
    reviveDeadHero(playerData, deadHero) {
        if ((playerData.items?.reviveScroll || 0) > 0) {
            playerData.items.reviveScroll -= 1;
            deadHero.isDead = false;
            this.showNotification(`✨ ชุบชีวิต ${deadHero.name} สำเร็จ! (คงเหลือใบชุบ ${playerData.items.reviveScroll} ใบ)`);
            return true;
        } else {
            this.showNotification("❌ ไม่มีใบชุบชีวิต! สามารถหาซื้อได้ที่ร้านค้าสมาคม");
            return false;
        }
    },

    // 4. ระบบหยุด Auto Summon เมื่อได้ตัวแรร์
    shouldStopAutoSummon(pulledRank, stopSetting) {
        // stopSetting: 'SSR' หรือ 'UR'
        const rankValue = { 'R': 1, 'SR': 2, 'SSR': 3, 'UR': 4, 'SECRET': 5 };
        return rankValue[pulledRank] >= rankValue[stopSetting];
    },

    // 5. ระบบบอสกิลด์รายวัน
    attackGuildBoss(playerData, guildData) {
        if (playerData.guildBossAttempts <= 0) {
            return this.showNotification("❌ โควต้าตีบอสกิลด์วันนี้หมดแล้ว");
        }
        const damage = Math.floor(playerData.teamPower * (0.8 + Math.random() * 0.4));
        guildData.bossCurrentHp = Math.max(0, guildData.bossCurrentHp - damage);
        playerData.guildBossAttempts -= 1;
        
        const guildCoinEarned = Math.floor(damage / 100) + 50;
        playerData.guildCoins = (playerData.guildCoins || 0) + guildCoinEarned;
        
        this.showNotification(`🐉 โจมตีบอสกิลด์ทำดาเมจ ${damage.toLocaleString()}! รับ ${guildCoinEarned} เหรียญกิลด์`);
    },

    showNotification(msg) {
        alert(msg); // สามารถเปลี่ยนเป็น Toast UI สวยๆ ในเว็บคุณได้
    }
};
