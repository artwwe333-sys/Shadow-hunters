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
const SESSION_SECRET = process.env.SESSION_SECRET || "replace-this-secret-before-deploying-" + crypto.randomBytes(24).toString("hex");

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
`);
const defaultSave = () => ({
  level: 1, exp: 0, gold: 500, gems: 30, rank: "E",
  hunters: [{id:"hunter_001", name:"เรน ผู้ตื่นรู้", rarity:"R", role:"นักดาบ", level:1, power:120}],
  inventory: [], floor: 1, shadows: [], pity: 0
});
const sessionMiddleware = session({
  store: new SQLiteStore({ db: "sessions.sqlite", dir: __dirname }),
  secret: SESSION_SECRET, resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 7*24*60*60*1000 }
});
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({limit:"32kb"}));
app.use(sessionMiddleware);
app.use("/api", rateLimit({windowMs: 60_000, limit: 100, standardHeaders: true, legacyHeaders: false}));
app.use(express.static(path.join(__dirname, "public")));

io.engine.use(sessionMiddleware);
const online = new Map();
io.on("connection", socket => {
  const user = socket.request.session.user;
  if (!user) return socket.disconnect(true);
  online.set(socket.id, {username:user.username, userId:user.id});
  io.emit("online", [...new Map([...online.values()].map(x=>[x.userId,x.username])).values()]);
  socket.emit("system", {text:`ยินดีต้อนรับ ${user.username} เข้าสู่ห้องนักล่า`});
  socket.on("chat", msg => {
    if (typeof msg !== "string") return;
    const clean = msg.trim().slice(0,180);
    if (clean) io.emit("chat", {username:user.username, text:clean, at:Date.now()});
  });
  socket.on("disconnect", () => {
    online.delete(socket.id);
    io.emit("online", [...new Map([...online.values()].map(x=>[x.userId,x.username])).values()]);
  });
});

const requireAuth = (req,res,next) => req.session.user ? next() : res.status(401).json({error:"กรุณาเข้าสู่ระบบก่อน"});
app.post("/api/register", async (req,res) => {
  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "");
  if (!/^[a-zA-Z0-9ก-๙_]{3,18}$/.test(username)) return res.status(400).json({error:"ชื่อผู้ใช้ต้องมี 3–18 ตัวอักษร ใช้ตัวอักษร ตัวเลข หรือ _"});
  if (password.length < 8 || password.length > 72) return res.status(400).json({error:"รหัสผ่านต้องมี 8–72 ตัวอักษร"});
  try {
    const hash = await bcrypt.hash(password, 12);
    const info = db.prepare("INSERT INTO users(username,password_hash) VALUES(?,?)").run(username, hash);
    const user = {id:Number(info.lastInsertRowid), username};
    db.prepare("INSERT INTO saves(user_id,data) VALUES(?,?)").run(user.id, JSON.stringify(defaultSave()));
    req.session.user = user;
    res.json({user});
  } catch(e) {
    if (String(e).includes("UNIQUE")) return res.status(409).json({error:"ชื่อผู้ใช้นี้ถูกใช้แล้ว"});
    res.status(500).json({error:"สมัครสมาชิกไม่สำเร็จ"});
  }
});
app.post("/api/login", async (req,res) => {
  const username = String(req.body.username || "").trim();
  const password = String(req.body.password || "");
  const row = db.prepare("SELECT * FROM users WHERE username=?").get(username);
  if (!row || !(await bcrypt.compare(password,row.password_hash))) return res.status(401).json({error:"ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง"});
  req.session.user = {id:row.id, username:row.username};
  res.json({user:req.session.user});
});
app.post("/api/logout", (req,res) => req.session.destroy(()=>res.json({ok:true})));
app.get("/api/me", (req,res) => res.json({user:req.session.user || null}));
app.get("/api/save", requireAuth, (req,res) => {
  const row = db.prepare("SELECT data FROM saves WHERE user_id=?").get(req.session.user.id);
  res.json({save:row ? JSON.parse(row.data) : defaultSave()});
});
app.put("/api/save", requireAuth, (req,res) => {
  const data = req.body.save;
  if (!data || typeof data !== "object" || JSON.stringify(data).length > 20000) return res.status(400).json({error:"ข้อมูลเซฟไม่ถูกต้อง"});
  // Keep economy and progression server-authoritative; client may only save non-critical UI settings in a later version.
  res.status(400).json({error:"การแก้ไขเซฟโดยตรงถูกปิดไว้ เพื่อป้องกันการโกง ใช้คำสั่งเกมจากเซิร์ฟเวอร์"});
});
const summonPool = [
 {name:"ไคลน์ นักดาบรัตติกาล",rarity:"R",role:"นักดาบ",power:120},
 {name:"มีรา ผู้ใช้เวทอาคม",rarity:"R",role:"จอมเวท",power:115},
 {name:"ดาเรน ผู้พิทักษ์",rarity:"SR",role:"แทงก์",power:190},
 {name:"เซราฟิน นักธนูจันทรา",rarity:"SR",role:"นักธนู",power:205},
 {name:"วาเร็กซ์ ราชันอสูร",rarity:"SSR",role:"ผู้ทำลาย",power:380},
 {name:"เอเรน่า จักรพรรดินีเงา",rarity:"SSR",role:"จอมเวท",power:360}
];
app.post("/api/summon", requireAuth, (req,res) => {
 const id=req.session.user.id;
 const row=db.prepare("SELECT data FROM saves WHERE user_id=?").get(id);
 const s=JSON.parse(row.data);
 if(s.gems<10) return res.status(400).json({error:"เพชรไม่เพียงพอ ต้องใช้ 10 เพชร"});
 s.gems-=10; s.pity=(s.pity||0)+1;
 const r=Math.random();
 let rarity = s.pity>=30 ? "SSR" : r<0.05 ? "SSR" : r<0.25 ? "SR" : "R";
 let pool=summonPool.filter(x=>x.rarity===rarity);
 const h=pool[Math.floor(Math.random()*pool.length)];
 const hero={...h,id:"h_"+crypto.randomBytes(5).toString("hex"),level:1};
 s.hunters.push(hero);
 if(rarity==="SSR") s.pity=0;
 db.prepare("UPDATE saves SET data=?,updated_at=CURRENT_TIMESTAMP WHERE user_id=?").run(JSON.stringify(s),id);
 res.json({hero,save:s});
});
app.post("/api/dungeon/clear", requireAuth, (req,res) => {
 const id=req.session.user.id;
 const row=db.prepare("SELECT data FROM saves WHERE user_id=?").get(id);
 const s=JSON.parse(row.data);
 const floor=Math.max(1,Math.min(100,Number(s.floor)||1));
 const reward={gold:100+floor*25, exp:20+floor*8, gems:floor%5===0?5:1};
 s.gold+=reward.gold; s.gems+=reward.gems; s.exp+=reward.exp;
 while(s.exp>=s.level*100){s.exp-=s.level*100;s.level++;s.rank=s.level>=30?"S":s.level>=20?"A":s.level>=12?"B":s.level>=6?"C":s.level>=3?"D":"E";}
 s.floor=Math.min(100,floor+1);
 db.prepare("UPDATE saves SET data=?,updated_at=CURRENT_TIMESTAMP WHERE user_id=?").run(JSON.stringify(s),id);
 res.json({reward,save:s});
});
app.get("*",(req,res)=>res.sendFile(path.join(__dirname,"public","index.html")));
server.listen(PORT,()=>console.log(`SHADOW HUNTER running on http://localhost:${PORT}`));
