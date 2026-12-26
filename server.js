
require("dotenv").config();

const express = require("express");
const session = require("express-session");
const helmet = require("helmet");
const Database = require("better-sqlite3");
const bcrypt = require("bcryptjs");
const path = require("path");
const fs = require("fs");

const app = express();
const PORT = Number(process.env.PORT) || 3000;

fs.mkdirSync(path.join(__dirname, "database"), { recursive: true });

const db = new Database(path.join(__dirname, "database", "edu-future.db"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 name TEXT NOT NULL,
 email TEXT NOT NULL UNIQUE,
 password_hash TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('student','parent','teacher')),
 grade TEXT,
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS parent_children (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 parent_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 UNIQUE(parent_id,student_id)
);

CREATE TABLE IF NOT EXISTS lessons (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 title TEXT NOT NULL,
 subject TEXT NOT NULL,
 grade TEXT NOT NULL,
 teacher TEXT NOT NULL,
 day TEXT NOT NULL,
 start_time TEXT NOT NULL,
 end_time TEXT NOT NULL,
 room TEXT
);

CREATE TABLE IF NOT EXISTS grades (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 subject TEXT NOT NULL,
 score REAL NOT NULL,
 note TEXT,
 teacher_id INTEGER NOT NULL REFERENCES users(id),
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS attendance (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 student_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 day TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('present','absent','late')),
 note TEXT,
 teacher_id INTEGER NOT NULL REFERENCES users(id),
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS materials (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 title TEXT NOT NULL,
 subject TEXT NOT NULL,
 description TEXT,
 url TEXT NOT NULL,
 teacher_id INTEGER NOT NULL REFERENCES users(id),
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS gps_consents (
 student_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 enabled INTEGER NOT NULL DEFAULT 0,
 updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS locations (
 student_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 latitude REAL NOT NULL,
 longitude REAL NOT NULL,
 accuracy REAL,
 updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);
`);

app.disable("x-powered-by");
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: false }));

app.use(session({
 name: "edu.sid",
 secret: process.env.SESSION_SECRET || "local-development-secret",
 resave: false,
 saveUninitialized: false,
 cookie: {
   httpOnly: true,
   sameSite: "lax",
   secure: false,
   maxAge: 8 * 60 * 60 * 1000
 }
}));

const publicDir = path.join(__dirname, "public");
app.use(express.static(publicDir));

function auth(req, res, next) {
 if (!req.session.user) {
   return res.status(401).json({ error: "Avval tizimga kiring." });
 }
 next();
}

function role(...roles) {
 return (req, res, next) => {
   if (!req.session.user) {
     return res.status(401).json({ error: "Tizimga kiring." });
   }
   if (!roles.includes(req.session.user.role)) {
     return res.status(403).json({ error: "Ruxsat mavjud emas." });
   }
   next();
 };
}

function userData(u) {
 return {
   id: u.id,
   name: u.name,
   email: u.email,
   role: u.role,
   grade: u.grade || ""
 };
}

function linked(parentId, studentId) {
 return !!db.prepare(
   "SELECT 1 FROM parent_children WHERE parent_id=? AND student_id=?"
 ).get(parentId, studentId);
}

function validUrl(value) {
 try {
   const u = new URL(value);
   return ["http:", "https:"].includes(u.protocol) ? u.href : null;
 } catch {
   return null;
 }
}

// REGISTER
app.post("/api/register", (req, res) => {
 const { name, email, password, role: userRole, grade } = req.body || {};

 if (!name || !email || !password ||
     !["student", "parent", "teacher"].includes(userRole)) {
   return res.status(400).json({
     error: "Barcha maydonlarni to‘ldiring."
   });
 }

 if (String(password).length < 6) {
   return res.status(400).json({
     error: "Parol kamida 6 ta belgidan iborat bo‘lsin."
   });
 }

 try {
   const hash = bcrypt.hashSync(String(password), 12);

   const result = db.prepare(`
     INSERT INTO users(name,email,password_hash,role,grade)
     VALUES(?,?,?,?,?)
   `).run(
     String(name).trim(),
     String(email).trim().toLowerCase(),
     hash,
     userRole,
     userRole === "student" ? String(grade || "") : ""
   );

   const user = userData(
     db.prepare("SELECT * FROM users WHERE id=?").get(result.lastInsertRowid)
   );

   req.session.regenerate(err => {
     if (err) return res.status(500).json({ error: "Sessiya xatosi." });
     req.session.user = user;
     res.json({ user });
   });

 } catch (error) {
   if (String(error).includes("UNIQUE")) {
     return res.status(409).json({
       error: "Bu email allaqachon ro‘yxatdan o‘tgan."
     });
   }
   res.status(500).json({ error: "Ro‘yxatdan o‘tishda xatolik." });
 }
});

// LOGIN
app.post("/api/login", (req, res) => {
 const email = String(req.body?.email || "").trim().toLowerCase();
 const password = String(req.body?.password || "");

 const user = db.prepare(
   "SELECT * FROM users WHERE email=?"
 ).get(email);

 if (!user || !bcrypt.compareSync(password, user.password_hash)) {
   return res.status(401).json({
     error: "Email yoki parol noto‘g‘ri."
   });
 }

 req.session.regenerate(err => {
   if (err) return res.status(500).json({ error: "Sessiya xatosi." });
   req.session.user = userData(user);
   res.json({ user: req.session.user });
 });
});

app.get("/api/me", (req, res) => {
 res.json({ user: req.session.user || null });
});

app.post("/api/logout", (req, res) => {
 req.session.destroy(() => {
   res.clearCookie("edu.sid");
   res.json({ ok: true });
 });
});

// LESSONS
app.get("/api/lessons", auth, (req, res) => {
 const u = req.session.user;
 let lessons;

 if (u.role === "student" && u.grade) {
   lessons = db.prepare(
     "SELECT * FROM lessons WHERE grade=? ORDER BY day,start_time"
   ).all(u.grade);
 } else {
   lessons = db.prepare(
     "SELECT * FROM lessons ORDER BY day,start_time"
   ).all();
 }

 res.json({ lessons });
});

app.post("/api/lessons", role("teacher"), (req, res) => {
 const { title, subject, grade, day, start_time, end_time, room } = req.body || {};

 if (![title, subject, grade, day, start_time, end_time].every(Boolean)) {
   return res.status(400).json({ error: "Dars ma’lumotlari to‘liq emas." });
 }

 const result = db.prepare(`
   INSERT INTO lessons(title,subject,grade,teacher,day,start_time,end_time,room)
   VALUES(?,?,?,?,?,?,?,?)
 `).run(
   title, subject, String(grade), req.session.user.name,
   day, start_time, end_time, room || ""
 );

 res.json({ id: result.lastInsertRowid });
});

// TEACHER'S STUDENT LIST
app.get("/api/students", role("teacher"), (req, res) => {
 const students = db.prepare(
   "SELECT id,name,email,grade FROM users WHERE role='student' ORDER BY name"
 ).all();

 res.json({ students });
});

// GRADES
app.get("/api/grades", auth, (req, res) => {
 const u = req.session.user;
 let grades;

 if (u.role === "student") {
   grades = db.prepare(`
     SELECT g.*,u.name AS student_name
     FROM grades g JOIN users u ON u.id=g.student_id
     WHERE g.student_id=? ORDER BY g.created_at DESC
   `).all(u.id);
 } else if (u.role === "parent") {
   grades = db.prepare(`
     SELECT g.*,u.name AS student_name
     FROM grades g
     JOIN users u ON u.id=g.student_id
     JOIN parent_children pc ON pc.student_id=u.id
     WHERE pc.parent_id=? ORDER BY g.created_at DESC
   `).all(u.id);
 } else {
   grades = db.prepare(`
     SELECT g.*,u.name AS student_name
     FROM grades g JOIN users u ON u.id=g.student_id
     ORDER BY g.created_at DESC
   `).all();
 }

 res.json({ grades });
});

app.post("/api/grades", role("teacher"), (req, res) => {
 const { student_id, subject, score, note } = req.body || {};
 const student = db.prepare(
   "SELECT id FROM users WHERE id=? AND role='student'"
 ).get(Number(student_id));

 const value = Number(score);

 if (!student || !subject || !Number.isFinite(value) || value < 0 || value > 100) {
   return res.status(400).json({ error: "Baho ma’lumotlarini tekshiring." });
 }

 db.prepare(`
   INSERT INTO grades(student_id,subject,score,note,teacher_id)
   VALUES(?,?,?,?,?)
 `).run(student.id, subject, value, note || "", req.session.user.id);

 res.json({ ok: true });
});

// ATTENDANCE
app.get("/api/attendance", auth, (req, res) => {
 const u = req.session.user;
 let rows;

 if (u.role === "student") {
   rows = db.prepare(`
     SELECT a.*,u.name AS student_name
     FROM attendance a JOIN users u ON u.id=a.student_id
     WHERE a.student_id=? ORDER BY a.day DESC
   `).all(u.id);
 } else if (u.role === "parent") {
   rows = db.prepare(`
     SELECT a.*,u.name AS student_name
     FROM attendance a
     JOIN users u ON u.id=a.student_id
     JOIN parent_children pc ON pc.student_id=u.id
     WHERE pc.parent_id=? ORDER BY a.day DESC
   `).all(u.id);
 } else {
   rows = db.prepare(`
     SELECT a.*,u.name AS student_name
     FROM attendance a JOIN users u ON u.id=a.student_id
     ORDER BY a.day DESC
   `).all();
 }

 res.json({ attendance: rows });
});

app.post("/api/attendance", role("teacher"), (req, res) => {
 const { student_id, day, status, note } = req.body || {};
 const student = db.prepare(
   "SELECT id FROM users WHERE id=? AND role='student'"
 ).get(Number(student_id));

 if (!student || !day || !["present","absent","late"].includes(status)) {
   return res.status(400).json({ error: "Davomat ma’lumotlarini tekshiring." });
 }

 db.prepare(`
   INSERT INTO attendance(student_id,day,status,note,teacher_id)
   VALUES(?,?,?,?,?)
 `).run(student.id, day, status, note || "", req.session.user.id);

 res.json({ ok: true });
});

// LIBRARY
app.get("/api/materials", auth, (req, res) => {
 const materials = db.prepare(`
   SELECT m.*,u.name AS teacher_name
   FROM materials m JOIN users u ON u.id=m.teacher_id
   ORDER BY m.created_at DESC
 `).all();

 res.json({ materials });
});

app.post("/api/materials", role("teacher"), (req, res) => {
 const { title, subject, description, url } = req.body || {};
 const safe = validUrl(url || "");

 if (!title || !subject || !safe) {
   return res.status(400).json({
     error: "Material nomi, fan va to‘g‘ri havola kiriting."
   });
 }

 db.prepare(`
   INSERT INTO materials(title,subject,description,url,teacher_id)
   VALUES(?,?,?,?,?)
 `).run(title, subject, description || "", safe, req.session.user.id);

 res.json({ ok: true });
});

// PARENT LINKS CHILD
app.post("/api/parent/link", role("parent"), (req, res) => {
 const email = String(req.body?.student_email || "").trim().toLowerCase();

 const student = db.prepare(
   "SELECT id FROM users WHERE email=? AND role='student'"
 ).get(email);

 if (!student) {
   return res.status(404).json({ error: "O‘quvchi topilmadi." });
 }

 try {
   db.prepare(
     "INSERT INTO parent_children(parent_id,student_id) VALUES(?,?)"
   ).run(req.session.user.id, student.id);

   res.json({ ok: true });
 } catch {
   res.status(409).json({ error: "Farzand avval bog‘langan." });
 }
});

app.get("/api/parent/children", role("parent"), (req, res) => {
 const children = db.prepare(`
   SELECT u.id,u.name,u.email,u.grade
   FROM users u
   JOIN parent_children pc ON pc.student_id=u.id
   WHERE pc.parent_id=?
 `).all(req.session.user.id);

 res.json({ children });
});

// GPS CONSENT
app.post("/api/gps/consent", role("student"), (req, res) => {
 const enabled = req.body?.enabled ? 1 : 0;

 db.prepare(`
   INSERT INTO gps_consents(student_id,enabled)
   VALUES(?,?)
   ON CONFLICT(student_id)
   DO UPDATE SET enabled=excluded.enabled,updated_at=CURRENT_TIMESTAMP
 `).run(req.session.user.id, enabled);

 if (!enabled) {
   db.prepare("DELETE FROM locations WHERE student_id=?")
     .run(req.session.user.id);
 }

 res.json({ enabled: !!enabled });
});

app.post("/api/gps/location", role("student"), (req, res) => {
 const id = req.session.user.id;

 const consent = db.prepare(
   "SELECT enabled FROM gps_consents WHERE student_id=?"
 ).get(id);

 if (!consent?.enabled) {
   return res.status(403).json({ error: "GPS roziligi berilmagan." });
 }

 const latitude = Number(req.body?.latitude);
 const longitude = Number(req.body?.longitude);
 const accuracy = Number(req.body?.accuracy || 0);

 if (!Number.isFinite(latitude) || !Number.isFinite(longitude) ||
     Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
   return res.status(400).json({ error: "GPS koordinatalari noto‘g‘ri." });
 }

 db.prepare(`
   INSERT INTO locations(student_id,latitude,longitude,accuracy)
   VALUES(?,?,?,?)
   ON CONFLICT(student_id) DO UPDATE SET
   latitude=excluded.latitude,
   longitude=excluded.longitude,
   accuracy=excluded.accuracy,
   updated_at=CURRENT_TIMESTAMP
 `).run(id, latitude, longitude, accuracy);

 res.json({ ok: true });
});

app.get("/api/parent/children/:id/location", role("parent"), (req, res) => {
 const id = Number(req.params.id);

 if (!linked(req.session.user.id, id)) {
   return res.status(403).json({ error: "Bu farzand profilingizga bog‘lanmagan." });
 }

 const consent = db.prepare(
   "SELECT enabled FROM gps_consents WHERE student_id=?"
 ).get(id);

 if (!consent?.enabled) {
   return res.status(403).json({ error: "O‘quvchi GPS ulashishga rozilik bermagan." });
 }

 const location = db.prepare(
   "SELECT * FROM locations WHERE student_id=?"
 ).get(id);

 if (!location) {
   return res.status(404).json({ error: "Hozircha joylashuv yuborilmagan." });
 }

 res.json({ location });
});

// FRONTEND
app.get("*", (req, res) => {
 res.sendFile(path.join(publicDir, "index.html"));
});

app.use((err, req, res, next) => {
 console.error(err);
 res.status(500).json({ error: "Server xatosi yuz berdi." });
});

app.listen(PORT, () => {
 console.log(`EDU FUTURE: http://localhost:${PORT}`);
});
