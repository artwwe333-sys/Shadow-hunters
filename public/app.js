let authMode="login",save=null,socket=null;
const $=id=>document.getElementById(id);

// เพิ่มสไตล์อนิเมชั่นการต่อสู้และหลอดเลือดอัตโนมัติ
(function injectBattleStyles(){
  const style = document.createElement("style");
  style.textContent = `
    #battleArenaModal {
      position: fixed; inset: 0; background: rgba(10, 12, 20, 0.92);
      z-index: 9999; display: flex; flex-direction: column; align-items: center; justify-content: center;
      padding: 16px; color: #fff; font-family: inherit;
    }
    .arena-box {
      width: 100%; max-width: 760px; background: #161b29; border: 1px solid #2e3856;
      border-radius: 14px; padding: 18px; box-shadow: 0 12px 35px rgba(0,0,0,0.7);
    }
    .arena-row {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(145px, 1fr));
      gap: 10px; margin: 12px 0;
    }
    .unit-card {
      position: relative; background: #1f263a; border: 1px solid #354166;
      border-radius: 10px; padding: 10px; text-align: center; transition: transform 0.2s, opacity 0.3s;
    }
    .unit-card.enemy { border-color: #662e3a; background: #261822; }
    .unit-hp-wrap {
      width: 100%; height: 10px; background: #0d1018; border-radius: 6px; overflow: hidden; margin-top: 6px;
    }
    .unit-hp-fill {
      height: 100%; background: #2ed573; transition: width 0.35s ease;
    }
    .unit-hp-text { font-size: 12px; margin-top: 4px; color: #cbd5e1; }
    @keyframes lungeUp { 0%{transform:translateY(0)} 45%{transform:translateY(-18px) scale(1.06)} 100%{transform:translateY(0)} }
    @keyframes hitShake { 0%,100%{transform:translateX(0)} 25%{transform:translateX(-8px);filter:brightness(1.8)} 75%{transform:translateX(8px)} }
    @keyframes healPulse { 0%{box-shadow:0 0 0 rgba(46,213,115,0)} 50%{box-shadow:0 0 20px rgba(46,213,115,0.85)} 100%{box-shadow:0 0 0 rgba(46,213,115,0)} }
    @keyframes floatPop { 0%{opacity:1;transform:translate(-50%,0)} 100%{opacity:0;transform:translate(-50%,-42px)} }
    .anim-atk { animation: lungeUp 0.4s ease; z-index: 5; }
    .anim-hit { animation: hitShake 0.35s ease; }
    .anim-heal { animation: healPulse 0.55s ease; }
    .float-dmg {
      position: absolute; top: 15%; left: 50%; font-weight: bold; font-size: 16px;
      pointer-events: none; text-shadow: 0 2px 4px #000; animation: floatPop 0.85s forwards; z-index: 20;
    }
    #arenaLog {
      height: 135px; overflow-y: auto; background: #0d111a; border-radius: 8px;
      padding: 10px; font-size: 13px; line-height: 1.5; border: 1px solid #262f47;
    }
  `;
  document.head.appendChild(style);
})();

async function api(url,options={}){const r=await fetch(url,{headers:{"Content-Type":"application/json"},...options});const d=await r.json();if(!r.ok)throw new Error(d.error||"เกิดข้อผิดพลาด");return d}
function toast(t){$("toast").textContent=t;$("toast").classList.add("show");setTimeout(()=>$("toast").classList.remove("show"),2400)}
function setAuthMode(m){authMode=m;document.querySelectorAll(".tab").forEach(b=>b.classList.toggle("active",b.dataset.auth===m));$("authSubmit").textContent=m==="login"?"เข้าสู่ระบบ":"สมัครสมาชิก";$("password").autocomplete=m==="login"?"current-password":"new-password";$("authError").textContent=""}
document.querySelectorAll(".tab").forEach(b=>b.onclick=()=>setAuthMode(b.dataset.auth));
$("authForm").onsubmit=async e=>{e.preventDefault();$("authError").textContent="";try{await api("/api/"+authMode,{method:"POST",body:JSON.stringify({username:$("username").value,password:$("password").value})});await enterGame()}catch(err){$("authError").textContent=err.message}};
async function enterGame(){const me=await api("/api/me");if(!me.user){$("auth").hidden=false;$("game").hidden=true;return}const data=await api("/api/save");save=data.save;$("auth").hidden=true;$("game").hidden=false;$("userBadge").textContent=me.user.username;$("welcome").textContent="ยินดีต้อนรับ "+me.user.username;render();connectSocket()}

function getRoleIcon(role){
  if(role==="จอมเวท") return "✧";
  if(role==="แทงก์") return "⬟";
  if(role==="ฮีลเลอร์") return "✚";
  if(role==="นักฆ่า") return "🗡";
  return "⚔";
}

function render(){
  $("mainHunterName").textContent=save.hunters[0]?.name||"นักล่าใหม่";
  $("mainPower").textContent=save.hunters[0]?.power||0;
  $("teamCount").textContent=Math.min(save.hunters.length,4)+" / 4";
  $("homeFloor").textContent=save.floor;
  $("missionDungeonCount").textContent=(save.floor>1?"1":"0")+"/1";
  $("missionDungeonProgress").style.width=(save.floor>1?"100%":"0%");
  $("missionSummonCount").textContent=(save.hunters.length>1?"1":"0")+"/1";
  $("missionSummonProgress").style.width=(save.hunters.length>1?"100%":"0%");
  $("level").textContent=save.level;
  $("exp").textContent=save.exp+" / "+(save.level*100)+" EXP";
  $("gold").textContent=save.gold.toLocaleString();
  $("gems").textContent=save.gems;
  $("hunterCount").textContent=save.hunters.length;
  $("rank").textContent=save.rank;
  $("floor").textContent=save.floor;

  $("hunterList").innerHTML=save.hunters.map(h=>{
    const skillText = h.skills ? h.skills.map(s=>s.name).join(" / ") : "โจมตีพื้นฐาน";
    const passiveText = h.passive ? `★ ${h.passive.name}: ${h.passive.desc}` : "";
    return `
      <div class="hunter card" style="flex-direction:column;align-items:stretch;gap:6px;">
        <div style="display:flex;align-items:center;gap:10px;">
          <div class="avatar">${getRoleIcon(h.role)}</div>
          <div style="flex:1;">
            <b>${esc(h.name)}</b>
            <small style="display:block;">${esc(h.role)} · Lv.${h.level||1} · พลัง ${h.power||100}</small>
          </div>
          <span class="rarity">${esc(h.rarity)}</span>
        </div>
        <div style="font-size:12px;color:#94a3b8;border-top:1px solid rgba(255,255,255,0.08);padding-top:4px;">
          <div><b>สกิลสุ่ม:</b> ${esc(skillText)}</div>
          ${passiveText ? `<div style="color:#fbbf24;">${esc(passiveText)}</div>` : ""}
        </div>
      </div>
    `;
  }).join("");
}

function esc(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&","<":"<",">":">",'"':""","'":"'"}[c]))}
function showPage(p){document.querySelectorAll(".page").forEach(x=>x.hidden=x.id!=="page-"+p);document.querySelectorAll(".navbtn").forEach(x=>x.classList.toggle("active",x.dataset.page===p))}
document.querySelectorAll(".navbtn").forEach(b=>b.onclick=()=>showPage(b.dataset.page));document.querySelectorAll("[data-goto]").forEach(b=>b.onclick=()=>showPage(b.dataset.goto));

$("summonBtn").onclick=async()=>{
  try{
    const d=await api("/api/summon",{method:"POST",body:"{}"});
    save=d.save;render();
    const sk = d.hero.skills ? d.hero.skills.map(x=>x.name).join(", ") : "";
    $("summonResult").textContent=`✦ [${d.hero.rarity}] ${d.hero.name} (${d.hero.role}) เข้าร่วมทีม! | สกิล: ${sk}`;
    toast("อัญเชิญสำเร็จ");
  }catch(e){toast(e.message)}
};

// เล่นอนิเมชั่นการต่อสู้ในดันเจี้ยน
function playDungeonAnimation(data, onFinish){
  const old = document.getElementById("battleArenaModal");
  if(old) old.remove();

  const modal = document.createElement("div");
  modal.id = "battleArenaModal";

  const renderUnit = (u, isEnemy) => `
    <div class="unit-card ${isEnemy ? "enemy" : ""}" id="unit_${u.instanceId}">
      <div style="font-size:11px;color:#94a3b8;">[${esc(u.rarity)}] ${esc(u.role)}</div>
      <div style="font-weight:bold;font-size:14px;margin:2px 0;">${esc(u.name)}</div>
      <div class="unit-hp-wrap"><div class="unit-hp-fill" id="hpfill_${u.instanceId}" style="width:100%;"></div></div>
      <div class="unit-hp-text" id="hptext_${u.instanceId}">HP: ${u.maxHp}/${u.maxHp}${u.shield>0?` (+โล่ ${u.shield})`:""}</div>
    </div>
  `;

  modal.innerHTML = `
    <div class="arena-box">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <h3 style="margin:0;">⚔️ การต่อสู้ในเกต ชั้น ${save.floor}</h3>
        <button id="skipBattleBtn" style="padding:5px 12px;border-radius:6px;border:none;background:#475569;color:#fff;cursor:pointer;">ข้ามอนิเมชั่น</button>
      </div>
      <div style="font-size:12px;color:#f87171;margin-top:8px;">ฝ่ายมอนสเตอร์</div>
      <div class="arena-row">${data.battle.initialEnemies.map(e=>renderUnit(e,true)).join("")}</div>
      <div style="font-size:12px;color:#38bdf8;margin-top:8px;">ทีมฮันเตอร์ของคุณ</div>
      <div class="arena-row">${data.battle.initialAllies.map(a=>renderUnit(a,false)).join("")}</div>
      <div id="arenaLog"></div>
      <div id="arenaResultBar" style="margin-top:12px;text-align:center;display:none;">
        <div id="arenaResultText" style="font-weight:bold;font-size:16px;margin-bottom:8px;"></div>
        <button id="closeArenaBtn" style="padding:8px 20px;border-radius:8px;border:none;background:#3b82f6;color:#fff;font-weight:bold;cursor:pointer;">ตกลง</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  const logBox = document.getElementById("arenaLog");
  let stopped = false;

  const spawnFloat = (unitId, text, color) => {
    const card = document.getElementById("unit_" + unitId);
    if(!card) return;
    const f = document.createElement("div");
    f.className = "float-dmg";
    f.style.color = color;
    f.textContent = text;
    card.appendChild(f);
    setTimeout(()=>f.remove(), 850);
  };

  const applyEvent = (ev) => {
    const atkCard = document.getElementById("unit_" + ev.attackerId);
    const tgtCard = document.getElementById("unit_" + ev.targetId);

    if(atkCard){
      atkCard.classList.remove("anim-atk");
      void atkCard.offsetWidth;
      atkCard.classList.add("anim-atk");
    }

    if(tgtCard){
      if(ev.type === "damage"){
        tgtCard.classList.remove("anim-hit");
        void tgtCard.offsetWidth;
        tgtCard.classList.add("anim-hit");
        spawnFloat(ev.targetId, ev.isCrit ? `-${ev.amount} CRIT!` : `-${ev.amount}`, ev.isCrit ? "#fbbf24" : "#ff4757");
      } else if(ev.type === "heal"){
        tgtCard.classList.remove("anim-heal");
        void tgtCard.offsetWidth;
        tgtCard.classList.add("anim-heal");
        spawnFloat(ev.targetId, `+${ev.amount} HP`, "#2ed573");
      } else if(ev.type === "shield"){
        spawnFloat(ev.targetId, `+โล่ ${ev.amount}`, "#38bdf8");
      }

      const pct = Math.max(0, Math.min(100, (ev.targetHp / ev.targetMaxHp) * 100));
      const fill = document.getElementById("hpfill_" + ev.targetId);
      const txt = document.getElementById("hptext_" + ev.targetId);
      if(fill){
        fill.style.width = pct + "%";
        fill.style.background = pct <= 25 ? "#ff4757" : pct <= 50 ? "#ffa502" : "#2ed573";
      }
      if(txt){
        txt.textContent = `HP: ${ev.targetHp}/${ev.targetMaxHp}${ev.targetShield>0?` (+โล่ ${ev.targetShield})`:""}`;
      }
      if(ev.targetHp <= 0){
        tgtCard.style.opacity = "0.4";
        tgtCard.style.filter = "grayscale(100%)";
      }
    }

    const p = document.createElement("div");
    p.textContent = "• " + ev.log;
    p.style.color = ev.type === "heal" ? "#4ade80" : ev.type === "shield" ? "#38bdf8" : "#f8fafc";
    logBox.appendChild(p);
    logBox.scrollTop = logBox.scrollHeight;
  };

  const finishBattle = () => {
    stopped = true;
    const bar = document.getElementById("arenaResultBar");
    const txt = document.getElementById("arenaResultText");
    bar.style.display = "block";
    if(data.win){
      txt.style.color = "#4ade80";
      txt.textContent = `🎉 พิชิตดันเจี้ยนสำเร็จ! ได้รับ +${data.reward.gold} Gold · +${data.reward.exp} EXP · +${data.reward.gems} Gems`;
    } else {
      txt.style.color = "#f87171";
      txt.textContent = "💀 ทีมของคุณพ่ายแพ้! ลองอัญเชิญฮันเตอร์เพิ่มหรือจัดทีมใหม่";
    }
    document.getElementById("closeArenaBtn").onclick = () => {
      modal.remove();
      onFinish();
    };
  };

  document.getElementById("skipBattleBtn").onclick = () => {
    if(stopped) return;
    data.battle.events.forEach(applyEvent);
    finishBattle();
  };

  let idx = 0;
  const step = () => {
    if(stopped) return;
    if(idx >= data.battle.events.length){
      finishBattle();
      return;
    }
    applyEvent(data.battle.events[idx++]);
    setTimeout(step, 550);
  };
  step();
}

$("clearDungeon").onclick=async()=>{
  try{
    const d=await api("/api/dungeon/clear",{method:"POST",body:"{}"});
    playDungeonAnimation(d, () => {
      save=d.save;
      render();
      if(d.win) toast(`พิชิตสำเร็จ! +${d.reward.gold} Gold · +${d.reward.exp} EXP · +${d.reward.gems} Gems`);
      else toast("พ่ายแพ้ในดันเจี้ยน!");
    });
  }catch(e){toast(e.message)}
};

$("logout").onclick=async()=>{if(socket)socket.disconnect();await api("/api/logout",{method:"POST"});$("auth").hidden=false;$("game").hidden=true;$("userBadge").textContent="GUEST"};
function connectSocket(){if(socket)socket.disconnect();socket=io();socket.on("online",users=>{$("onlineList").innerHTML=users.map(u=>`<div class="online-user">${esc(u)}</div>`).join("")||"ยังไม่มีนักล่าออนไลน์"});socket.on("chat",m=>addChat(m.username,m.text));socket.on("system",m=>addChat("SYSTEM",m.text))}
function addChat(name,msg){const el=document.createElement("div");el.className="chat-line";const b=document.createElement("b");b.textContent=name+": ";el.append(b,document.createTextNode(msg));$("chatLog").append(el);$("chatLog").scrollTop=$("chatLog").scrollHeight}
$("chatForm").onsubmit=e=>{e.preventDefault();const v=$("chatInput").value.trim();if(v&&socket){socket.emit("chat",v);$("chatInput").value=""}};
api("/api/me").then(d=>{if(d.user)enterGame()}).catch(()=>{});
