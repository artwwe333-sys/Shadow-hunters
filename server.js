// เพิ่มใน server.js

// 1. รับรางวัล AFK ออฟไลน์ (คำนวณจากเวลาจริงบน Server สูงสุด 24 ชม.)
app.post("/api/afk/claim", requireAuth, (req, res) => {
  try {
    const out = loadAndSave(req.session.user.id, (s) => {
      const now = Date.now();
      const last = Number(s.lastAfkClaimAt) || now;
      const mins = Math.min(1440, Math.floor((now - last) / 60000));
      if (mins < 1) throw new Error("สะสมรางวัล AFK ยังไม่ครบ 1 นาที");

      const stageFactor = (Number(s.gateIndex) + 1) * Math.pow(3, Number(s.worldTier) || 0);
      const goldGain = Math.floor(mins * 25 * stageFactor);
      const expGain = Math.floor(mins * 15 * stageFactor);

      s.gold += goldGain;
      s.lastAfkClaimAt = now;
      grantExpAndRank(s, expGain);
      return { mins, goldGain, expGain };
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// 2. จุติฮันเตอร์ (Rebirth) เมื่อเลเวลถึง 100 -> รีเซ็ตเป็น Lv.1 แต่ได้ตัวคูณพลังถาวร +85% ต่อขั้น
app.post("/api/hunter/rebirth", requireAuth, (req, res) => {
  try {
    const out = loadAndSave(req.session.user.id, (s) => {
      const h = s.hunters.find((x) => x.id === String(req.body.hunterId || ""));
      if (!h) throw new Error("ไม่พบฮันเตอร์");
      if ((h.level || 1) < 100) throw new Error("ต้องเลเวล 100 ขึ้นไปจึงจะจุติได้");

      const rb = Number(h.rebirth) || 0;
      const cost = Math.floor(50000 * Math.pow(2.2, rb));
      if (s.gold < cost) throw new Error(`ต้องใช้ ${cost.toLocaleString()} Gold`);

      s.gold -= cost;
      h.level = 1;
      h.rebirth = rb + 1;
      // คูณสเตตัสพื้นฐานถาวร
      h.stats.hp = Math.round(h.stats.hp * 1.85);
      h.stats.atk = Math.round(h.stats.atk * 1.85);
      h.stats.def = Math.round(h.stats.def * 1.85);
      h.power = calcHunterPower(h, s.inventory);
      return { hunter: h };
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// 3. จุติโลก (World Tier Ascension) เมื่อเคลียร์เกตสุดท้ายสำเร็จ
app.post("/api/world/ascend", requireAuth, (req, res) => {
  try {
    const out = loadAndSave(req.session.user.id, (s) => {
      if (s.gateIndex < GATE_TIERS.length - 1) {
        throw new Error("ต้องไปถึงเกตระดับสูงสุดของโลกปัจจุบันก่อน");
      }
      s.worldTier = (Number(s.worldTier) || 0) + 1;
      s.gateIndex = 0; // กลับไปเริ่มเกต 1 ใน World Tier ใหม่ที่โหดขึ้น 12 เท่า
      s.gems += 200 * s.worldTier;
      return { worldTier: s.worldTier };
    });
    res.json(out);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});
