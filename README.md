# SHADOW HUNTER — REFORGED

ชุดโปรเจกต์ที่จัดระเบียบและปรับหน้าตาใหม่ โดยคงระบบเกมและ API เดิมไว้เพื่อให้เซฟเก่าและฟีเจอร์หลักทำงานต่อได้

## สิ่งที่ปรับใหม่

- ปรับ visual system ทั้งเกมเป็นโทน dark fantasy / hunter command center พร้อม responsive layout สำหรับมือถือ
- ออกแบบหน้าเข้าสู่ระบบและสมัครสมาชิกใหม่ พร้อม validation, loading state และข้อความผิดพลาดที่อ่านง่าย
- ปรับการจัดการ session ตอน login/register ด้วย `regenerate()` และ `save()` เพื่อลดความเสี่ยง session fixation
- เพิ่ม rate limit เฉพาะ endpoint login/register และลดเพดาน API ทั่วไปให้เหมาะสมขึ้น
- บังคับกำหนด `SESSION_SECRET` เมื่อรัน production แทนการสุ่ม secret ใหม่ทุกครั้งที่เซิร์ฟเวอร์เริ่ม
- เพิ่ม package scripts, environment example และคำแนะนำติดตั้ง
- คงชื่อ DOM IDs, API routes, ระบบต่อสู้, กาชา, ทีม, อุปกรณ์, ภารกิจ, ร้านค้า, กิลด์ และแชทเดิมไว้

## ติดตั้งและรัน

ต้องใช้ Node.js 18 ขึ้นไป

```bash
npm install
npm start
```

เปิด `http://localhost:3000`

## ใช้งาน production

ตั้ง environment variables ก่อนเริ่มระบบ:

```bash
NODE_ENV=production
SESSION_SECRET=<random-secret-at-least-32-characters>
PORT=3000
```

แนะนำให้ใช้ HTTPS หลัง reverse proxy และตั้งค่า `SESSION_SECRET` ให้คงที่ระหว่าง deploy เพื่อไม่ให้ session ทั้งหมดหลุดเมื่อ restart

## โครงสร้าง

```text
shadow-hunter-rebuilt/
├── server.js
├── package.json
├── .env.example
├── README.md
└── public/
    ├── index.html
    ├── login.html
    ├── style.css
    ├── login.js
    ├── app.js
    ├── game-balance.js
    └── game-features.js
```

## หมายเหตุ

- ฐานข้อมูล SQLite และ session database จะถูกสร้างในโฟลเดอร์โปรเจกต์เมื่อเริ่มรันครั้งแรก
- ถ้ามีฐานข้อมูลเดิม ให้นำไฟล์ `shadow-hunter.db` และ `sessions.sqlite` ไปวางในโฟลเดอร์โปรเจกต์ใหม่นี้ก่อนเริ่มใช้งาน เพื่อรักษาบัญชีและข้อมูลเดิม
- ระบบเกมเดิมยังใช้ค่าความสมดุลและกติกาจากโค้ดต้นฉบับ การปรับครั้งนี้เน้น UI, การจัดแพ็กเกจ และความปลอดภัยของ session/auth ไม่ได้เปลี่ยนสูตรดรอปหรือระบบต่อสู้ทั้งหมด
