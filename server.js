// server.js — ToolFlix API (Render + Postgres)
// 🔥 SUPER ADMIN TOTAL (Srgokucheats)
// 🔐 Admin normal via ADMIN_KEY
// 👑 Srgokucheats tem TODOS poderes sem ADMIN_KEY

const express = require("express");
const cors = require("cors");
const { Pool } = require("pg");
const https = require("https");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");

const app = express();
const corsOptions = {
  origin: "*",
  methods: ["GET","POST","OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization", "X-Admin-Key", "x-admin-key"],
  optionsSuccessStatus: 204,
};

app.use(cors(corsOptions));
app.options("*", cors(corsOptions));

// Backup “na marra” (evita render/proxy comer header)
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.header("Access-Control-Allow-Headers", "Content-Type, Authorization, x-admin-key, X-Admin-Key");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

app.use(express.json());

const PORT = process.env.PORT || 3000;
const ADMIN_KEY = process.env.ADMIN_KEY || "CHANGE_ME";
const JWT_SECRET = process.env.JWT_SECRET || "TOOLFLIX_SECRET_123";
if (ADMIN_KEY === "CHANGE_ME") console.warn("⚠️ ADMIN_KEY usando valor padrão! Configure ADMIN_KEY no Render.");
if (JWT_SECRET === "TOOLFLIX_SECRET_123") console.warn("⚠️ JWT_SECRET usando valor padrão! Configure JWT_SECRET no Render.");

// 👑 SUPER ADMIN FIXO
const MASTER_NICK = "Srgokucheats";

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false },
});

/* =========================
   MIDDLEWARES
========================= */

// Auth normal (JWT obrigatório)
function auth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";

  if (!token)
    return res.status(401).json({ ok: false, error: "NO_TOKEN" });

  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    return res.status(401).json({ ok: false, error: "TOKEN_INVALID" });
  }
}

// 🔥 Auth opcional (para permitir ADMIN_KEY ou JWT)
function authOptional(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";

  if (!token) return next();

  try {
    req.user = jwt.verify(token, JWT_SECRET);
  } catch {}
  next();
}

// 🔐 ADMIN OU SUPER ADMIN
function requireAdminOrMaster(req, res, next) {

  // 1️⃣ Admin normal via key
  const key = req.headers["x-admin-key"];
  if (key && key === ADMIN_KEY) return next();

  // 2️⃣ Super Admin via JWT
  if (req.user && req.user.nick === MASTER_NICK) return next();

  return res.status(403).json({ ok: false, error: "ADMIN_OR_MASTER_REQUIRED" });
}

/* =========================
   HELPERS
========================= */

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    https
      .get(url, (resp) => {
        let data = "";
        resp.on("data", (chunk) => (data += chunk));
        resp.on("end", () => {
          try {
            resolve(JSON.parse(data));
          } catch (e) {
            reject(e);
          }
        });
      })
      .on("error", reject);
  });
}

function getVisitorKey(req) {
  const bodyKey = (req.body?.guestKey || "").toString().trim();
  const queryKey = (req.query?.guestKey || "").toString().trim();

  if (req.user?.id) return `user:${req.user.id}`;
  if (bodyKey) return `guest:${bodyKey}`;
  if (queryKey) return `guest:${queryKey}`;

  const ip = (req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "guest")
    .toString()
    .split(",")[0]
    .trim();

  return `guest:${ip}`;
}

const ONLINE_WINDOW_MS = 2 * 60 * 1000;
async function cleanupExpiredPremiumAccounts() {
  const now = Date.now();
  await pool.query(`
    UPDATE users
    SET premium = false,
        premium_removed_at = COALESCE(premium_removed_at, $1),
        premium_removed_by = COALESCE(premium_removed_by, 'auto_expire')
    WHERE premium = true
      AND premium_until IS NOT NULL
      AND premium_until <= $1
  `, [now]);
}

function maskToken(token) {
  const t = (token || '').toString().trim();
  if (!t) return null;
  if (t.length <= 8) return t;
  return `${t.slice(0,4)}...${t.slice(-4)}`;
}

function xpToLevel(xp) {
  xp = Number(xp || 0);
  if (xp < 100) return 1;
  if (xp < 250) return 2;
  if (xp < 500) return 3;
  if (xp < 750) return 4;
  if (xp < 1250) return 5;
  let level = 6;
  let max = 1900;
  while (xp >= max) {
    level++;
    const delta = 650 + (level - 7) * 150;
    max += delta;
    if (level > 1000) break;
  }
  return level;
}

function levelToAvatar(level, slot = 1) {
  const n = Math.max(1, Math.min(15, Number(level || 1)));
  const s = Math.max(1, Math.min(3, Number(slot || 1)));
  return `level-${n}-${s}.webp`;
}

function normalizeAvatarFilename(raw, levelFallback = 1) {
  const clean = String(raw || "").trim().toLowerCase();

  const multi = clean.match(/^level-(\d+)-([1-3])\.webp$/i);
  if (multi) {
    const n = Math.max(1, Math.min(15, Number(multi[1] || 1)));
    const s = Math.max(1, Math.min(3, Number(multi[2] || 1)));
    return `level-${n}-${s}.webp`;
  }

  const old = clean.match(/^level-(\d+)(?:-([1-3]))?\.webp$/i);
  if (old) {
    const n = Math.max(1, Math.min(15, Number(old[1] || 1)));
    return `level-${n}-1.webp`;
  }

  return "level-1-1.webp"; // avatar base (os outros só pela loja)
}

const PROFILE_ACHIEVEMENTS = [
  { id: "yt_1", type: "youtube", need: 1 },
  { id: "yt_5", type: "youtube", need: 5 },
  { id: "yt_15", type: "youtube", need: 15 },
  { id: "yt_30", type: "youtube", need: 30 },
  { id: "yt_60", type: "youtube", need: 60 },
  { id: "yt_120", type: "youtube", need: 120 },
  { id: "dl_3", type: "downloads", need: 3 },
  { id: "dl_10", type: "downloads", need: 10 },
  { id: "dl_25", type: "downloads", need: 25 },
  { id: "dl_50", type: "downloads", need: 50 },
  { id: "dl_100", type: "downloads", need: 100 },
  { id: "dl_200", type: "downloads", need: 200 },
  { id: "fv_5", type: "favorites", need: 5 },
  { id: "fv_15", type: "favorites", need: 15 },
  { id: "fv_30", type: "favorites", need: 30 },
  { id: "fv_60", type: "favorites", need: 60 },
  { id: "fv_100", type: "favorites", need: 100 },
  { id: "fv_200", type: "favorites", need: 200 },
  { id: "th_1", type: "themes", need: 1 },
  { id: "th_5", type: "themes", need: 5 },
  { id: "th_15", type: "themes", need: 15 },
  { id: "th_30", type: "themes", need: 30 },
  { id: "th_60", type: "themes", need: 60 },
  { id: "th_120", type: "themes", need: 120 },
  { id: "pr_1", type: "premium", need: 1 },
];

function buildProfileStatsRow(row) {
  const xp = Number(row?.xp || 0);
  const level = xpToLevel(xp);
  const counts = {
    downloads: Number(row?.downloads_count || 0),
    favorites: Number(row?.favorites_count || 0),
    themes: Number(row?.themes_count || 0),
    youtube: Number(row?.youtube_count || 0),
    premium: row?.premium ? 1 : 0,
  };

  let unlocked = 0;
  for (const ach of PROFILE_ACHIEVEMENTS) {
    if (Number(counts[ach.type] || 0) >= Number(ach.need || 0)) unlocked++;
  }
  const platinum = unlocked === PROFILE_ACHIEVEMENTS.length && PROFILE_ACHIEVEMENTS.length > 0;

  return {
    id: row.id,
    nick: row.nick,
    xp,
    level,
    avatar: normalizeAvatarFilename(row?.avatar, level),
    frame: normalizeFrame(row?.frame),
    points: Number(row?.points || 0),
    ...cosmeticView(row),
    premium: !!row.premium,
    premiumUntil: row.premium_until ? Number(row.premium_until) : null,
    passwordTemp: !!row.password_temp,
    createdAt: row.created_at ? Number(row.created_at) : null,
    lastLoginAt: row.last_login_at ? Number(row.last_login_at) : null,
    stats: counts,
    achievements: {
      unlockedCount: unlocked + (platinum ? 1 : 0),
      totalCount: PROFILE_ACHIEVEMENTS.length + 1,
      platinum,
    }
  };
}


/* =========================
   INIT DATABASE
========================= */

async function initDb() {

  // USERS
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users(
      id TEXT PRIMARY KEY,
      nick TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      xp BIGINT DEFAULT 0,
      created_at BIGINT NOT NULL
    );
  `);

  await pool.query(`CREATE INDEX IF NOT EXISTS users_nick_idx ON users(nick);`);

  await pool.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS premium BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS premium_since BIGINT,
    ADD COLUMN IF NOT EXISTS premium_until BIGINT,
    ADD COLUMN IF NOT EXISTS premium_token_used TEXT,
    ADD COLUMN IF NOT EXISTS premium_removed_at BIGINT,
    ADD COLUMN IF NOT EXISTS premium_removed_by TEXT,
    ADD COLUMN IF NOT EXISTS downloads_count BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS favorites_count BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS themes_count BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS youtube_count BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS last_login_at BIGINT,
    ADD COLUMN IF NOT EXISTS password_temp BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS password_temp_set_at BIGINT,
    ADD COLUMN IF NOT EXISTS avatar TEXT,
    ADD COLUMN IF NOT EXISTS frame TEXT DEFAULT 'auto';
  `);

  await pool.query(`CREATE INDEX IF NOT EXISTS users_premium_idx ON users(premium);`);

  /* =========================
     CHAT
  ========================= */

  await pool.query(`
    CREATE TABLE IF NOT EXISTS chats(
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      created_at BIGINT NOT NULL,
      expires_at BIGINT NOT NULL
    );
  `);
  // 🔥 garante coluna de última atividade (para ordenar chats como WhatsApp)
  await pool.query(`
    ALTER TABLE chats
    ADD COLUMN IF NOT EXISTS last_activity_at BIGINT NOT NULL DEFAULT 0;
  `);

  // backfill: se estiver 0, usa created_at ou última mensagem
  await pool.query(`
    UPDATE chats c
    SET last_activity_at = COALESCE(
      (SELECT MAX(created_at) FROM chat_messages m WHERE m.chat_id = c.id),
      c.created_at
    )
    WHERE c.last_activity_at = 0
  `);


  await pool.query(`
    CREATE INDEX IF NOT EXISTS chats_user_idx ON chats(user_id);
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS chats_expires_idx ON chats(expires_at);
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS chat_messages(
      id TEXT PRIMARY KEY,
      chat_id TEXT NOT NULL,
      sender TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at BIGINT NOT NULL
    );
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS chat_messages_chat_idx 
    ON chat_messages(chat_id, created_at);
  `);

  /* =========================
     GAMES
  ========================= */

  await pool.query(`
    CREATE TABLE IF NOT EXISTS games(
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      link TEXT NOT NULL,
      image TEXT DEFAULT '',
      category TEXT DEFAULT '',
      premium BOOLEAN DEFAULT false,
      created_at BIGINT NOT NULL
    );
  `);

  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS games_link_unique 
    ON games(link);
  `);


  await pool.query(`
    ALTER TABLE games
    ADD COLUMN IF NOT EXISTS description TEXT DEFAULT '',
    ADD COLUMN IF NOT EXISTS trailer_url TEXT DEFAULT '',
    ADD COLUMN IF NOT EXISTS downloads BIGINT NOT NULL DEFAULT 0;
  `);


  /* =========================
     TOKENS + PREMIUM
  ========================= */

  await pool.query(`
    CREATE TABLE IF NOT EXISTS tokens(
      token TEXT PRIMARY KEY,
      created_at BIGINT NOT NULL,
      expires_at BIGINT NOT NULL,
      used_by TEXT,
      used_at BIGINT
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS premium_users(
      user_id TEXT PRIMARY KEY,
      since BIGINT NOT NULL
    );
  `);

  // 🤖 Bot de token: 1 token por usuário (user_id é chave primária)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS token_requests(
      user_id TEXT PRIMARY KEY,
      token TEXT NOT NULL,
      created_at BIGINT NOT NULL
    );
  `);
  /* =========================
     VISITAS (CONTADOR GLOBAL)
  ========================= */

  await pool.query(`
    CREATE TABLE IF NOT EXISTS site_stats(
      key TEXT PRIMARY KEY,
      value BIGINT NOT NULL
    );
  `);

  // garante a chave "visits"
  await pool.query(`
    INSERT INTO site_stats(key, value)
    VALUES('visits', 0)
    ON CONFLICT (key) DO NOTHING;
  `);

  /* =========================
     VISITANTES / ONLINE
  ========================= */

  await pool.query(`
    CREATE TABLE IF NOT EXISTS site_visitors(
      id BIGSERIAL PRIMARY KEY,
      visitor_key TEXT NOT NULL,
      user_id TEXT,
      nick TEXT NOT NULL,
      xp BIGINT DEFAULT 0,
      is_guest BOOLEAN DEFAULT true,
      first_seen_at BIGINT NOT NULL,
      last_seen_at BIGINT NOT NULL
    );
  `);

  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS site_visitors_visitor_key_unique
    ON site_visitors(visitor_key);
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS site_visitors_last_seen_idx
    ON site_visitors(last_seen_at DESC);
  `);

  /* =========================
     GLOBAL CHAT
  ========================= */

  await pool.query(`
    CREATE TABLE IF NOT EXISTS global_chat(
      id TEXT PRIMARY KEY,
      sender_key TEXT NOT NULL,
      user_id TEXT,
      nick TEXT NOT NULL,
      xp BIGINT DEFAULT 0,
      level BIGINT DEFAULT 1,
      is_guest BOOLEAN DEFAULT true,
      message TEXT NOT NULL,
      created_at BIGINT NOT NULL
    );
  `);

  await pool.query(`
    ALTER TABLE global_chat
    ADD COLUMN IF NOT EXISTS frame TEXT DEFAULT 'auto';
  `);

  await pool.query(`
    ALTER TABLE global_chat
    ADD COLUMN IF NOT EXISTS big_emoji TEXT DEFAULT NULL;
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS global_chat_created_idx
    ON global_chat(created_at ASC);
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS global_chat_sender_idx
    ON global_chat(sender_key, created_at DESC);
  `);

  /* =========================
     PROMOS (Shopee affiliate)
  ========================= */

  await pool.query(`
    CREATE TABLE IF NOT EXISTS promos(
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      image TEXT DEFAULT '',
      link TEXT NOT NULL,
      price_old TEXT DEFAULT '',
      price_new TEXT DEFAULT '',
      created_at BIGINT NOT NULL
    );
  `);

  await pool.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS promos_link_unique
    ON promos(link);
  `);

  /* =========================
     LOJA / PONTOS / DESAFIOS
  ========================= */

  await pool.query(`
    ALTER TABLE users
    ADD COLUMN IF NOT EXISTS points BIGINT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS name_color TEXT,
    ADD COLUMN IF NOT EXISTS badge TEXT,
    ADD COLUMN IF NOT EXISTS title TEXT,
    ADD COLUMN IF NOT EXISTS profile_bg TEXT,
    ADD COLUMN IF NOT EXISTS login_streak INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS login_streak_day TEXT;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS user_inventory(
      user_id TEXT NOT NULL,
      item_id TEXT NOT NULL,
      acquired_at BIGINT NOT NULL,
      PRIMARY KEY (user_id, item_id)
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS points_log(
      id BIGSERIAL PRIMARY KEY,
      user_id TEXT NOT NULL,
      delta BIGINT NOT NULL,
      reason TEXT NOT NULL,
      created_at BIGINT NOT NULL
    );
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS points_log_user_idx ON points_log(user_id, created_at DESC);`);

  // Presentes entre jogadores (log + avisos pendentes)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS gifts(
      id BIGSERIAL PRIMARY KEY,
      from_user_id TEXT NOT NULL,
      from_nick TEXT NOT NULL,
      to_user_id TEXT NOT NULL,
      to_nick TEXT NOT NULL,
      item_id TEXT NOT NULL,
      price BIGINT NOT NULL,
      message TEXT,
      created_at BIGINT NOT NULL,
      seen_at BIGINT
    );
  `);
  await pool.query(`CREATE INDEX IF NOT EXISTS gifts_to_idx ON gifts(to_user_id, seen_at);`);
  await pool.query(`CREATE INDEX IF NOT EXISTS gifts_from_idx ON gifts(from_user_id, created_at DESC);`);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS challenge_claims(
      user_id TEXT NOT NULL,
      challenge_id TEXT NOT NULL,
      period_key TEXT NOT NULL,
      claimed_at BIGINT NOT NULL,
      PRIMARY KEY (user_id, challenge_id, period_key)
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS daily_stats(
      user_id TEXT NOT NULL,
      day TEXT NOT NULL,
      downloads INT NOT NULL DEFAULT 0,
      favorites INT NOT NULL DEFAULT 0,
      themes INT NOT NULL DEFAULT 0,
      youtube INT NOT NULL DEFAULT 0,
      chat INT NOT NULL DEFAULT 0,
      xp_bought INT NOT NULL DEFAULT 0,
      PRIMARY KEY (user_id, day)
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_meta(
      key TEXT PRIMARY KEY,
      value TEXT,
      updated_at BIGINT
    );
  `);

  // 🔄 RESET ÚNICO: todo mundo volta pro avatar base e sem moldura.
  // Roda só uma vez (marcado em app_meta). Antes disso, guarda um backup dos valores antigos.
  const resetDone = await pool.query(`SELECT 1 FROM app_meta WHERE key='shop_reset_v1' LIMIT 1`);
  if (!resetDone.rowCount) {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS users_cosmetics_backup_v1 AS
      SELECT id, avatar, frame FROM users;
    `);
    await pool.query(`UPDATE users SET avatar='level-1-1.webp', frame='none'`);
    await pool.query(
      `INSERT INTO app_meta(key, value, updated_at) VALUES('shop_reset_v1','done',$1)`,
      [Date.now()]
    );
    console.log("🔄 Reset de avatares/molduras aplicado (shop_reset_v1).");
  }

}

// 🚀 Inicializa banco antes de subir servidor
initDb()
  .then(async () => {
    console.log("✅ Banco carregado");

    



app.listen(PORT, () => {
      console.log("ToolFlix API rodando na porta", PORT);
    });
  })
  .catch((e) => {
    console.error("❌ Erro initDb:", e);
    process.exit(1);
  });

/* =========================
   ADMIN SET XP
========================= */

app.post("/api/admin/set-xp", authOptional, requireAdminOrMaster, async (req, res) => {
  try {

    const nick = (req.body?.nick || "").toString().trim();
    const xp = Number(req.body?.xp || 0);

    if (!nick) {
      return res.status(400).json({
        ok: false,
        error: "NICK_REQUIRED"
      });
    }

    if (!Number.isFinite(xp) || xp < 0) {
      return res.status(400).json({
        ok: false,
        error: "INVALID_XP"
      });
    }

    const result = await pool.query(
      `
      UPDATE users
      SET xp = $1
      WHERE LOWER(nick) = LOWER($2)
      RETURNING id, nick, xp, premium
      `,
      [xp, nick]
    );

    if (!result.rows.length) {
      return res.status(404).json({
        ok: false,
        error: "USER_NOT_FOUND"
      });
    }

    return res.json({
      ok: true,
      user: result.rows[0]
    });

  } catch (e) {

    console.error("SET_XP_FAIL:", e);

    return res.status(500).json({
      ok: false,
      error: "SET_XP_FAIL"
    });

  }
});


app.get("/", (req, res) =>
  res.json({ ok: true, name: "ToolFlix API" })
);

app.get("/ping", (req, res) => {
  res.status(200).send("ok");
});

// UptimeRobot e alguns proxies usam HEAD. Vamos responder bonito.
app.head("/ping", (req, res) => res.sendStatus(200));
app.head("/", (req, res) => res.sendStatus(200));


/* =========================
   AUTH (REGISTER / LOGIN)
========================= */

app.post("/api/register", async (req, res) => {
  try {
    const nick = (req.body?.nick || "").toString().trim();
    const password = (req.body?.password || "").toString();

    if (!nick)
      return res.status(400).json({ ok: false, error: "NICK_REQUIRED" });

    if (!password || password.length < 6)
      return res.status(400).json({ ok: false, error: "PASS_MIN_6" });

    const hash = await bcrypt.hash(password, 10);
    const id = "u_" + Math.random().toString(36).slice(2, 10);

    await pool.query(
      `INSERT INTO users(id,nick,password_hash,xp,created_at)
       VALUES($1,$2,$3,0,$4)`,
      [id, nick, hash, Date.now()]
    );

    res.json({ ok: true });

  } catch {
    res.status(400).json({ ok: false, error: "NICK_EXISTS" });
  }
});

app.post("/api/login", async (req, res) => {
  try {
    const nick = (req.body?.nick || "").toString().trim();
    const password = (req.body?.password || "").toString();

    const r = await pool.query(
      `SELECT * FROM users WHERE nick=$1 LIMIT 1`,
      [nick]
    );

    if (r.rowCount === 0)
      return res.status(401).json({ ok: false, error: "INVALID" });

    const user = r.rows[0];
    const match = await bcrypt.compare(password, user.password_hash);

    if (!match)
      return res.status(401).json({ ok: false, error: "INVALID" });

    await pool.query(
      `UPDATE users SET last_login_at=$2 WHERE id=$1`,
      [user.id, Date.now()]
    );

    const token = jwt.sign(
      {
        id: user.id,
        nick: user.nick,
        role: user.nick === MASTER_NICK ? "master" : "user"
      },
      JWT_SECRET,
      { expiresIn: "30d" }
    );

    res.json({
      ok: true,
      token,
      user: {
        id: user.id,
        nick: user.nick,
        xp: Number(user.xp || 0),
        avatar: normalizeAvatarFilename(user.avatar, xpToLevel(Number(user.xp || 0))),
        frame: normalizeFrame(user.frame),
        password_temp: !!user.password_temp,
      },
    });

  } catch (e) {
    console.error("LOGIN_FAIL:", e);
    res.status(500).json({ ok: false, error: "LOGIN_FAIL" });
  }
});
/* =========================
   USER + XP
========================= */

app.get("/api/me", auth, async (req, res) => {
    const r = await pool.query(
      `SELECT id,nick,xp,premium,premium_until,created_at,last_login_at,
              downloads_count,favorites_count,themes_count,youtube_count,password_temp,avatar,frame,points,name_color,badge,title,profile_bg
         FROM users WHERE id=$1 LIMIT 1`,
      [req.user.id]
    );

  if (r.rowCount === 0)
    return res.status(404).json({ ok: false, error: "NOT_FOUND" });

  const user = buildProfileStatsRow(r.rows[0]);
  res.json({ ok: true, user });
});

app.post("/api/add-xp", auth, async (req, res) => {
  try {
    const amount = Number(req.body?.amount || 0);

    if (amount <= 0 || amount > 1000)
      return res.status(400).json({ ok: false, error: "AMOUNT_INVALID" });

    await pool.query(
      `UPDATE users SET xp = COALESCE(xp, 0) + $1 WHERE id=$2`,
      [amount, req.user.id]
    );

    const r = await pool.query(
      `SELECT xp, avatar FROM users WHERE id=$1 LIMIT 1`,
      [req.user.id]
    );

    if (r.rowCount === 0)
      return res.status(404).json({ ok: false, error: "USER_NOT_FOUND" });

    const xp = Number(r.rows[0]?.xp || 0);
    const level = xpToLevel(xp);
    return res.json({ ok: true, xp, level, avatar: normalizeAvatarFilename(r.rows[0]?.avatar, level) });
  } catch (e) {
    console.error("ADD_XP_FAIL:", e);
    return res.status(500).json({ ok: false, error: "ADD_XP_FAIL" });
  }
});

app.get("/api/profile/me", auth, async (req, res) => {
  try {
    await cleanupExpiredPremiumAccounts();
    const r = await pool.query(
      `SELECT id,nick,xp,premium,premium_until,created_at,last_login_at,
              downloads_count,favorites_count,themes_count,youtube_count,password_temp,avatar,frame,points,name_color,badge,title,profile_bg
         FROM users WHERE id=$1 LIMIT 1`,
      [req.user.id]
    );

    if (r.rowCount === 0)
      return res.status(404).json({ ok: false, error: "NOT_FOUND" });

    const profile = buildProfileStatsRow(r.rows[0]);
    delete profile.passwordTemp;
    return res.json({ ok: true, profile });
  } catch (e) {
    console.error("PROFILE_ME_FAIL:", e);
    return res.status(500).json({ ok: false, error: "PROFILE_ME_FAIL" });
  }
});

app.get("/api/profile/:nick", async (req, res) => {
  try {
    await cleanupExpiredPremiumAccounts();
    const nick = (req.params.nick || "").toString().trim();
    const r = await pool.query(
      `SELECT id,nick,xp,premium,premium_until,created_at,last_login_at,
              downloads_count,favorites_count,themes_count,youtube_count,password_temp,avatar,frame,points,name_color,badge,title,profile_bg
         FROM users
         WHERE LOWER(nick)=LOWER($1)
         LIMIT 1`,
      [nick]
    );

    if (r.rowCount === 0)
      return res.status(404).json({ ok: false, error: "NOT_FOUND" });

    const profile = buildProfileStatsRow(r.rows[0]);
    delete profile.passwordTemp;
    delete profile.points;
    return res.json({ ok: true, profile });
  } catch (e) {
    console.error("PROFILE_PUBLIC_FAIL:", e);
    return res.status(500).json({ ok: false, error: "PROFILE_PUBLIC_FAIL" });
  }
});

app.post("/api/profile/avatar", auth, async (req, res) => {
  try {
    const avatar = normalizeAvatarFilename(req.body?.avatar, 1);
    const requestedLevel = Number((avatar.match(/^level-(\d+)(?:-([1-3]))?\.webp$/i) || [])[1] || 1);

    const userR = await pool.query(
      `SELECT id,nick,xp,premium,premium_until,created_at,last_login_at,
              downloads_count,favorites_count,themes_count,youtube_count,password_temp,avatar,frame,points,name_color,badge,title,profile_bg
         FROM users WHERE id=$1 LIMIT 1`,
      [req.user.id]
    );

    if (userR.rowCount === 0)
      return res.status(404).json({ ok: false, error: "NOT_FOUND" });

    if (avatar !== BASE_AVATAR && !(await userOwns(req.user.id, "avatar:" + avatar.replace(".webp", "")))) {
      return res.status(403).json({ ok: false, error: "AVATAR_LOCKED" });
    }

    await pool.query(`UPDATE users SET avatar=$2 WHERE id=$1`, [req.user.id, avatar]);

    const r = await pool.query(
      `SELECT id,nick,xp,premium,premium_until,created_at,last_login_at,
              downloads_count,favorites_count,themes_count,youtube_count,password_temp,avatar,frame,points,name_color,badge,title,profile_bg
         FROM users WHERE id=$1 LIMIT 1`,
      [req.user.id]
    );

    return res.json({ ok: true, profile: buildProfileStatsRow(r.rows[0]) });
  } catch (e) {
    console.error("PROFILE_AVATAR_FAIL:", e);
    return res.status(500).json({ ok: false, error: "PROFILE_AVATAR_FAIL" });
  }
});

app.post("/api/profile/frame", auth, async (req, res) => {
  try {
    const frame = (req.body?.frame || "auto").toString().trim();
    const validFrames = ["auto", "none", "1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14", "15"];
    if (!validFrames.includes(frame)) {
      return res.status(400).json({ ok: false, error: "INVALID_FRAME" });
    }

    const userR = await pool.query(`SELECT xp FROM users WHERE id=$1 LIMIT 1`, [req.user.id]);
    if (userR.rowCount === 0) return res.status(404).json({ ok: false, error: "NOT_FOUND" });

    const finalFrame = frame === "auto" ? "none" : frame;
    if (finalFrame !== "none" && !(await userOwns(req.user.id, "frame:" + finalFrame))) {
      return res.status(403).json({ ok: false, error: "FRAME_LOCKED" });
    }

    await pool.query(`UPDATE users SET frame=$2 WHERE id=$1`, [req.user.id, finalFrame]);

    const r = await pool.query(
      `SELECT id,nick,xp,premium,premium_until,created_at,last_login_at,
              downloads_count,favorites_count,themes_count,youtube_count,password_temp,avatar,frame,points,name_color,badge,title,profile_bg
         FROM users WHERE id=$1 LIMIT 1`,
      [req.user.id]
    );

    return res.json({ ok: true, profile: buildProfileStatsRow(r.rows[0]) });
  } catch (e) {
    console.error("PROFILE_FRAME_FAIL:", e);
    return res.status(500).json({ ok: false, error: "PROFILE_FRAME_FAIL" });
  }
});

app.post("/api/profile/action", auth, async (req, res) => {
  try {
    const type = (req.body?.type || "").toString().trim().toLowerCase();
    let amount = Number(req.body?.amount || 1);
    if (!Number.isFinite(amount) || amount <= 0) amount = 1;
    amount = Math.min(amount, 50);

    const columnMap = {
      download: "downloads_count",
      downloads: "downloads_count",
      favorite: "favorites_count",
      favorites: "favorites_count",
      theme: "themes_count",
      themes: "themes_count",
      youtube: "youtube_count",
    };

    const col = columnMap[type];
    if (!col) {
      return res.status(400).json({ ok: false, error: "ACTION_INVALID" });
    }

    await pool.query(
      `UPDATE users SET ${col} = COALESCE(${col}, 0) + $1 WHERE id=$2`,
      [amount, req.user.id]
    );
    bumpDaily(req.user.id, col.replace("_count", ""), amount).catch((e) => console.error("BUMP_DAILY_FAIL:", e));

    const r = await pool.query(
      `SELECT id,nick,xp,premium,premium_until,created_at,last_login_at,
              downloads_count,favorites_count,themes_count,youtube_count,password_temp,avatar,frame,points,name_color,badge,title,profile_bg
         FROM users WHERE id=$1 LIMIT 1`,
      [req.user.id]
    );

    if (r.rowCount === 0)
      return res.status(404).json({ ok: false, error: "NOT_FOUND" });

    return res.json({ ok: true, profile: buildProfileStatsRow(r.rows[0]) });
  } catch (e) {
    console.error("PROFILE_ACTION_FAIL:", e);
    return res.status(500).json({ ok: false, error: "PROFILE_ACTION_FAIL" });
  }
});

/* =========================
   🛍️ LOJA / INVENTÁRIO / DESAFIOS (pontos)
   - Preços, desafios e recompensas ficam todos aqui em cima, é só editar os números.
   - Tudo é validado no servidor (saldo, posse, limites). O front só pede.
========================= */

const BASE_AVATAR = "level-1-1.webp"; // avatar base de todo mundo (grátis, sempre disponível)

// Limite de XP que cada usuário pode comprar por dia
const XP_DAILY_CAP = 1500;

// Preços por faixa de nível do avatar / moldura (editável)
const AVATAR_TIERS = [
  { upTo: 4,  rarity: "common",    price: 100 },
  { upTo: 9,  rarity: "rare",      price: 250 },
  { upTo: 13, rarity: "epic",      price: 500 },
  { upTo: 15, rarity: "legendary", price: 1000 },
];
const FRAME_TIERS = [
  { upTo: 4,  rarity: "common",    price: 150 },
  { upTo: 9,  rarity: "rare",      price: 350 },
  { upTo: 13, rarity: "epic",      price: 700 },
  { upTo: 15, rarity: "legendary", price: 1200 },
];

// Nomes coloridos: a chave vira a classe CSS "nc-<chave>" no site
const COLOR_ITEMS = [
  { key: "ruby",      name: "Rubi",            price: 80,  rarity: "common" },
  { key: "ocean",     name: "Oceano",          price: 80,  rarity: "common" },
  { key: "lime",      name: "Limão",           price: 80,  rarity: "common" },
  { key: "sun",       name: "Sol",             price: 80,  rarity: "common" },
  { key: "violet",    name: "Violeta",         price: 80,  rarity: "common" },
  { key: "orange",    name: "Laranja",         price: 80,  rarity: "common" },
  { key: "sunset",    name: "Pôr do sol",      price: 300, rarity: "rare" },
  { key: "aurora",    name: "Aurora",          price: 300, rarity: "rare" },
  { key: "ice",       name: "Gelo",            price: 300, rarity: "rare" },
  { key: "rainbow",   name: "Arco-íris",       price: 600, rarity: "epic" },
  { key: "neon",      name: "Neon",            price: 600, rarity: "epic" },
  { key: "goldshine", name: "Ouro brilhante",  price: 800, rarity: "legendary" },
];

// Selos ao lado do nome
const BADGE_ITEMS = [
  { key: "controller", emoji: "🎮", name: "Controle",  price: 150, rarity: "common" },
  { key: "fire",       emoji: "🔥", name: "Fogo",      price: 150, rarity: "common" },
  { key: "star",       emoji: "⭐", name: "Estrela",   price: 200, rarity: "common" },
  { key: "rocket",     emoji: "🚀", name: "Foguete",   price: 250, rarity: "rare" },
  { key: "ghost",      emoji: "👻", name: "Fantasma",  price: 250, rarity: "rare" },
  { key: "skull",      emoji: "💀", name: "Caveira",   price: 300, rarity: "rare" },
  { key: "diamond",    emoji: "💎", name: "Diamante",  price: 500, rarity: "epic" },
  { key: "dragon",     emoji: "🐉", name: "Dragão",    price: 600, rarity: "epic" },
  { key: "crown",      emoji: "👑", name: "Coroa",     price: 800, rarity: "legendary" },
];

// Títulos (texto pequeno embaixo do nome no chat)
const TITLE_ITEMS = [
  { key: "gamer",    text: "Gamer Raiz",         price: 200, rarity: "common" },
  { key: "cacador",  text: "Caçador de Jogos",   price: 250, rarity: "rare" },
  { key: "veterano", text: "Veterano",           price: 350, rarity: "rare" },
  { key: "modder",   text: "Mestre dos Mods",    price: 450, rarity: "epic" },
  { key: "lenda",    text: "Lenda do ToolFlix",  price: 900, rarity: "legendary" },
];

// Emojis gigantes do bate papo (comprados na loja, enviados como mensagem gigante)
const BIG_EMOJI_ITEMS = [
  { key: "fire",      emoji: "🔥", name: "Fogo",            price: 100, rarity: "common" },
  { key: "laugh",     emoji: "😂", name: "Rindo alto",      price: 100, rarity: "common" },
  { key: "heart",     emoji: "❤️", name: "Coração",         price: 150, rarity: "common" },
  { key: "hundred",   emoji: "💯", name: "Cem por cento",   price: 200, rarity: "rare" },
  { key: "angry",     emoji: "😡", name: "Bravo",           price: 200, rarity: "rare" },
  { key: "party",     emoji: "🎉", name: "Festa",           price: 250, rarity: "rare" },
  { key: "cry",       emoji: "😭", name: "Chorando",        price: 250, rarity: "rare" },
  { key: "mindblown", emoji: "🤯", name: "Cabeça explodindo", price: 300, rarity: "epic" },
  { key: "poop",      emoji: "💩", name: "Cocô",            price: 300, rarity: "epic" },
  { key: "ghost",     emoji: "👻", name: "Fantasma",        price: 350, rarity: "epic" },
  { key: "skull",     emoji: "💀", name: "Caveira",         price: 400, rarity: "epic" },
  { key: "rocket",    emoji: "🚀", name: "Foguete",         price: 500, rarity: "legendary" },
  { key: "dragon",    emoji: "🐉", name: "Dragão",          price: 600, rarity: "legendary" },
  { key: "crown",     emoji: "👑", name: "Coroa real",      price: 800, rarity: "legendary" },
];

// Fundos de perfil (todos épicos). A imagem fica em /toolflix/assets/img/backgrounds/<key>.webp
// (+ <key>-thumb.webp para a prévia na loja). Para mudar o preço, edite BG_PRICE.
const BG_PRICE = 900;
const BG_ITEMS = [
  { key: "nebula-roxa",     name: "Nebulosa Roxa" },
  { key: "aurora-boreal",   name: "Aurora Boreal" },
  { key: "neon-synthwave",  name: "Neon Synthwave" },
  { key: "magma",           name: "Magma" },
  { key: "abismo-azul",     name: "Abismo Azul" },
  { key: "galaxia-dourada", name: "Galáxia Dourada" },
];

// Pacotes de XP (consumíveis: não vão pro inventário)
const XP_PACKS = [
  { amount: 100,  price: 60 },
  { amount: 500,  price: 250 },
  { amount: 1000, price: 450 },
];

// Desafios. period: daily | weekly | once
const CHALLENGES = [
  // ---- diários (resetam todo dia, horário de Brasília)
  { id: "daily_login", period: "daily",  kind: "login",     need: 1,  reward: 10, title: "Login diário",         desc: "Entre no ToolFlix hoje" },
  { id: "d_download",  period: "daily",  stat: "downloads",  need: 1,  reward: 10, title: "Baixe um jogo",        desc: "Faça 1 download hoje" },
  { id: "d_favorite",  period: "daily",  stat: "favorites",  need: 2,  reward: 8,  title: "Favoritos do dia",     desc: "Favorite 2 jogos hoje" },
  { id: "d_theme",     period: "daily",  stat: "themes",     need: 1,  reward: 5,  title: "Trocar de visual",     desc: "Troque o tema do site" },
  { id: "d_youtube",   period: "daily",  stat: "youtube",    need: 1,  reward: 8,  title: "Assista um trailer",   desc: "Veja 1 trailer hoje" },
  { id: "d_chat",      period: "daily",  stat: "chat",       need: 5,  reward: 10, title: "Bater papo",           desc: "Mande 5 mensagens no chat global" },
  // ---- semanais (resetam na segunda-feira)
  { id: "w_login",     period: "weekly", kind: "loginDays",  need: 5,  reward: 60, title: "Presença na semana",   desc: "Faça login em 5 dias diferentes" },
  { id: "w_download",  period: "weekly", stat: "downloads",  need: 7,  reward: 50, title: "Baixador da semana",   desc: "Faça 7 downloads na semana" },
  { id: "w_favorite",  period: "weekly", stat: "favorites",  need: 10, reward: 40, title: "Curador",              desc: "Favorite 10 jogos na semana" },
  { id: "w_youtube",   period: "weekly", stat: "youtube",    need: 10, reward: 40, title: "Cinéfilo gamer",       desc: "Veja 10 trailers na semana" },
  { id: "w_chat",      period: "weekly", stat: "chat",       need: 30, reward: 40, title: "Alma do chat",         desc: "Mande 30 mensagens na semana" },
  // ---- conquistas únicas
  { id: "o_level_5",   period: "once",   kind: "level",      need: 5,  reward: 50,  title: "Nível 5",             desc: "Chegue ao nível 5" },
  { id: "o_level_10",  period: "once",   kind: "level",      need: 10, reward: 100, title: "Nível 10",            desc: "Chegue ao nível 10" },
  { id: "o_level_15",  period: "once",   kind: "level",      need: 15, reward: 200, title: "Nível 15",            desc: "Chegue ao nível 15" },
  { id: "o_first_buy", period: "once",   kind: "purchases",  need: 1,  reward: 25,  title: "Primeira compra",     desc: "Compre qualquer item na loja" },
];

// Bônus de sequência no login diário (somado aos 10 pontos base)
function streakBonus(streak) {
  if (streak >= 30) return 50;
  if (streak >= 7) return 15;
  if (streak >= 3) return 5;
  return 0;
}

// ---------- catálogo ----------
function tierFor(tiers, n) {
  return tiers.find((t) => n <= t.upTo) || tiers[tiers.length - 1];
}

const SHOP_ITEMS = [];

for (let L = 1; L <= 15; L++) {
  for (let S = 1; S <= 3; S++) {
    const key = `level-${L}-${S}`;
    const file = `${key}.webp`;
    if (file === BASE_AVATAR) continue; // o base não é vendido
    const t = tierFor(AVATAR_TIERS, L);
    SHOP_ITEMS.push({
      id: `avatar:${key}`, type: "avatar", key, file,
      name: `Avatar ${(L - 1) * 3 + S}`, price: t.price, rarity: t.rarity,
    });
  }
}
for (let n = 1; n <= 15; n++) {
  const t = tierFor(FRAME_TIERS, n);
  SHOP_ITEMS.push({
    id: `frame:${n}`, type: "frame", key: String(n), frame: n,
    name: `Moldura ${n}`, price: t.price, rarity: t.rarity,
  });
}
COLOR_ITEMS.forEach((c) =>
  SHOP_ITEMS.push({ id: `color:${c.key}`, type: "color", key: c.key, name: c.name, price: c.price, rarity: c.rarity })
);
BADGE_ITEMS.forEach((b) =>
  SHOP_ITEMS.push({ id: `badge:${b.key}`, type: "badge", key: b.key, emoji: b.emoji, name: b.name, price: b.price, rarity: b.rarity })
);
TITLE_ITEMS.forEach((t) =>
  SHOP_ITEMS.push({ id: `title:${t.key}`, type: "title", key: t.key, text: t.text, name: t.text, price: t.price, rarity: t.rarity })
);
XP_PACKS.forEach((p) =>
  SHOP_ITEMS.push({ id: `xp:${p.amount}`, type: "xp", key: String(p.amount), amount: p.amount, name: `+${p.amount} XP`, price: p.price, rarity: "common" })
);
BG_ITEMS.forEach((b) =>
  SHOP_ITEMS.push({ id: `bg:${b.key}`, type: "bg", key: b.key, name: b.name, price: BG_PRICE, rarity: "epic" })
);
BIG_EMOJI_ITEMS.forEach((e) =>
  SHOP_ITEMS.push({ id: `emote:${e.key}`, type: "emote", key: e.key, emoji: e.emoji, name: e.name, price: e.price, rarity: e.rarity })
);

const SHOP_BY_ID = new Map(SHOP_ITEMS.map((i) => [i.id, i]));
const COLOR_KEYS = new Set(COLOR_ITEMS.map((c) => c.key));
const BG_KEYS = new Set(BG_ITEMS.map((b) => b.key));
const BADGE_EMOJI = Object.fromEntries(BADGE_ITEMS.map((b) => [b.key, b.emoji]));
const EMOTE_BY_KEY = Object.fromEntries(BIG_EMOJI_ITEMS.map((e) => [e.key, e.emoji]));
const TITLE_TEXT = Object.fromEntries(TITLE_ITEMS.map((t) => [t.key, t.text]));

// Como o nome colorido / selo / título aparecem no chat e no perfil
function cosmeticView(row) {
  const nc = row?.name_color && COLOR_KEYS.has(row.name_color) ? `nc-${row.name_color}` : "";
  const badge = row?.badge ? BADGE_EMOJI[row.badge] || "" : "";
  const title = row?.title ? TITLE_TEXT[row.title] || "" : "";
  const profileBg = row?.profile_bg && BG_KEYS.has(row.profile_bg) ? row.profile_bg : "";
  return { nameClass: nc, badgeEmoji: badge, titleText: title, profileBg };
}

function normalizeFrame(f) {
  const s = String(f || "none").trim();
  if (s === "auto" || s === "") return "none";
  return s;
}

// ---------- datas (horário de Brasília, UTC-3) ----------
function dayKey(ts = Date.now()) {
  return new Date(ts - 3 * 3600 * 1000).toISOString().slice(0, 10);
}
function weekRange(day) {
  const d = new Date(day + "T00:00:00Z");
  const dow = (d.getUTCDay() + 6) % 7; // segunda = 0
  const start = new Date(d.getTime() - dow * 86400000);
  const end = new Date(start.getTime() + 6 * 86400000);
  return { start: start.toISOString().slice(0, 10), end: end.toISOString().slice(0, 10) };
}

// ---------- contadores diários (base dos desafios) ----------
const DAILY_COLS = new Set(["downloads", "favorites", "themes", "youtube", "chat"]);

async function bumpDaily(userId, col, n) {
  if (!DAILY_COLS.has(col)) return;
  const amt = Math.max(0, Math.min(Number(n) || 0, 50));
  if (!amt) return;
  await pool.query(
    `INSERT INTO daily_stats(user_id, day, ${col}) VALUES($1,$2,$3)
     ON CONFLICT (user_id, day) DO UPDATE SET ${col} = daily_stats.${col} + EXCLUDED.${col}`,
    [userId, dayKey(), amt]
  );
}

async function userOwns(userId, itemId) {
  const r = await pool.query(
    `SELECT 1 FROM user_inventory WHERE user_id=$1 AND item_id=$2 LIMIT 1`,
    [userId, itemId]
  );
  return r.rowCount > 0;
}

const PROFILE_COLS = `id,nick,xp,premium,premium_until,created_at,last_login_at,
              downloads_count,favorites_count,themes_count,youtube_count,password_temp,avatar,frame,points,name_color,badge,title,profile_bg`;

async function loadProfileRow(userId) {
  const r = await pool.query(`SELECT ${PROFILE_COLS} FROM users WHERE id=$1 LIMIT 1`, [userId]);
  return r.rows[0] || null;
}

/* ---------- LOJA ---------- */

app.get("/api/shop", auth, async (req, res) => {
  try {
    const u = await pool.query(
      `SELECT points, avatar, frame, name_color, badge, title, profile_bg FROM users WHERE id=$1 LIMIT 1`,
      [req.user.id]
    );
    if (!u.rowCount) return res.status(404).json({ ok: false, error: "NOT_FOUND" });
    const row = u.rows[0];

    const inv = await pool.query(`SELECT item_id FROM user_inventory WHERE user_id=$1`, [req.user.id]);
    const owned = new Set(inv.rows.map((x) => x.item_id));

    const today = dayKey();
    const xpDay = await pool.query(
      `SELECT xp_bought FROM daily_stats WHERE user_id=$1 AND day=$2`,
      [req.user.id, today]
    );
    const xpBought = Number(xpDay.rows[0]?.xp_bought || 0);
    const giftsToday = await giftsSentToday(pool, req.user.id);

    const baseItem = {
      id: "avatar:level-1-1", type: "avatar", key: "level-1-1", file: BASE_AVATAR,
      name: "Avatar 1", price: 0, rarity: "common", owned: true, base: true,
    };

    const items = [baseItem].concat(
      SHOP_ITEMS.map((i) => ({ ...i, owned: i.type === "xp" ? false : owned.has(i.id) }))
    );

    res.json({
      ok: true,
      points: Number(row.points || 0),
      equipped: {
        avatar: normalizeAvatarFilename(row.avatar, 1).replace(".webp", ""),
        frame: normalizeFrame(row.frame),
        color: row.name_color || null,
        badge: row.badge || null,
        title: row.title || null,
        bg: row.profile_bg && BG_KEYS.has(row.profile_bg) ? row.profile_bg : null,
      },
      xpDailyCap: XP_DAILY_CAP,
      xpBoughtToday: xpBought,
      giftDailyLimit: GIFT_DAILY_LIMIT,
      giftsLeftToday: Math.max(0, GIFT_DAILY_LIMIT - giftsToday),
      items,
    });
  } catch (e) {
    console.error("SHOP_FAIL:", e);
    res.status(500).json({ ok: false, error: "SHOP_FAIL" });
  }
});

app.post("/api/shop/buy", auth, async (req, res) => {
  const itemId = String(req.body?.id || "");
  const item = SHOP_BY_ID.get(itemId);
  if (!item) return res.status(400).json({ ok: false, error: "INVALID_ITEM" });

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    const ur = await client.query(`SELECT points, xp FROM users WHERE id=$1 FOR UPDATE`, [req.user.id]);
    if (!ur.rowCount) {
      await client.query("ROLLBACK");
      return res.status(404).json({ ok: false, error: "NOT_FOUND" });
    }
    const points = Number(ur.rows[0].points || 0);

    if (item.type !== "xp") {
      const has = await client.query(
        `SELECT 1 FROM user_inventory WHERE user_id=$1 AND item_id=$2`,
        [req.user.id, item.id]
      );
      if (has.rowCount) {
        await client.query("ROLLBACK");
        return res.status(409).json({ ok: false, error: "ALREADY_OWNED" });
      }
    }

    if (points < item.price) {
      await client.query("ROLLBACK");
      return res.status(402).json({ ok: false, error: "NOT_ENOUGH_POINTS", need: item.price, have: points });
    }

    if (item.type === "xp") {
      const today = dayKey();
      const d = await client.query(
        `SELECT xp_bought FROM daily_stats WHERE user_id=$1 AND day=$2 FOR UPDATE`,
        [req.user.id, today]
      );
      const bought = Number(d.rows[0]?.xp_bought || 0);
      if (bought + item.amount > XP_DAILY_CAP) {
        await client.query("ROLLBACK");
        return res.status(429).json({
          ok: false, error: "XP_DAILY_LIMIT", cap: XP_DAILY_CAP, bought,
        });
      }
      await client.query(
        `INSERT INTO daily_stats(user_id, day, xp_bought) VALUES($1,$2,$3)
         ON CONFLICT (user_id, day) DO UPDATE SET xp_bought = daily_stats.xp_bought + EXCLUDED.xp_bought`,
        [req.user.id, today, item.amount]
      );
      await client.query(
        `UPDATE users SET points = points - $2, xp = COALESCE(xp,0) + $3 WHERE id=$1`,
        [req.user.id, item.price, item.amount]
      );
    } else {
      await client.query(`UPDATE users SET points = points - $2 WHERE id=$1`, [req.user.id, item.price]);
      await client.query(
        `INSERT INTO user_inventory(user_id, item_id, acquired_at) VALUES($1,$2,$3)`,
        [req.user.id, item.id, Date.now()]
      );
    }

    await client.query(
      `INSERT INTO points_log(user_id, delta, reason, created_at) VALUES($1,$2,$3,$4)`,
      [req.user.id, -item.price, `buy:${item.id}`, Date.now()]
    );

    await client.query("COMMIT");

    const row = await loadProfileRow(req.user.id);
    res.json({ ok: true, item: { id: item.id, name: item.name, type: item.type }, profile: buildProfileStatsRow(row) });
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch {}
    console.error("SHOP_BUY_FAIL:", e);
    res.status(500).json({ ok: false, error: "SHOP_BUY_FAIL" });
  } finally {
    client.release();
  }
});

/* ---------- PRESENTES ---------- */

const GIFT_DAILY_LIMIT = 5;            // presentes que cada jogador pode enviar por dia (horário de Brasília)
const GIFT_MSG_MAX = 80;               // tamanho máximo da mensagem do presente
const GIFT_ANNOUNCE_IN_CHAT = true;    // true = avisa no bate papo público; false = só o amigo fica sabendo

function giftDayStartMs() {
  return Date.parse(dayKey() + "T00:00:00-03:00");
}

async function giftsSentToday(db, userId) {
  const r = await db.query(
    `SELECT COUNT(*) AS c FROM gifts WHERE from_user_id=$1 AND created_at>=$2`,
    [userId, giftDayStartMs()]
  );
  return Number(r.rows[0]?.c || 0);
}

// sugestões de nick enquanto digita
app.get("/api/shop/gift-users", auth, async (req, res) => {
  try {
    const q = String(req.query.q || "").trim().slice(0, 32).replace(/[\\%_]/g, "\\$&");
    if (q.length < 2) return res.json({ ok: true, users: [] });
    const r = await pool.query(
      `SELECT nick FROM users WHERE nick ILIKE $1 AND id <> $2 ORDER BY nick ASC LIMIT 8`,
      [q + "%", req.user.id]
    );
    res.json({ ok: true, users: r.rows.map((x) => x.nick) });
  } catch (e) {
    console.error("GIFT_USERS_FAIL:", e);
    res.status(500).json({ ok: false, error: "GIFT_USERS_FAIL" });
  }
});

app.post("/api/shop/gift", auth, async (req, res) => {
  const item = SHOP_BY_ID.get(String(req.body?.id || ""));
  if (!item) return res.status(400).json({ ok: false, error: "INVALID_ITEM" });
  if (item.type === "xp" || !(item.price > 0)) return res.status(400).json({ ok: false, error: "NOT_GIFTABLE" });

  const toNick = String(req.body?.nick || "").trim();
  if (!toNick) return res.status(400).json({ ok: false, error: "NICK_REQUIRED" });
  const message = String(req.body?.message || "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, GIFT_MSG_MAX);

  const client = await pool.connect();
  try {
    await client.query("BEGIN");

    // trava o remetente (evita gastar os mesmos pontos em dois presentes ao mesmo tempo)
    const me = await client.query(`SELECT id, nick, points FROM users WHERE id=$1 FOR UPDATE`, [req.user.id]);
    if (!me.rowCount) {
      await client.query("ROLLBACK");
      return res.status(404).json({ ok: false, error: "NOT_FOUND" });
    }
    const sender = me.rows[0];

    const to = await client.query(`SELECT id, nick FROM users WHERE LOWER(nick)=LOWER($1) LIMIT 1`, [toNick]);
    if (!to.rowCount) {
      await client.query("ROLLBACK");
      return res.status(404).json({ ok: false, error: "USER_NOT_FOUND" });
    }
    const target = to.rows[0];
    if (String(target.id) === String(sender.id)) {
      await client.query("ROLLBACK");
      return res.status(400).json({ ok: false, error: "SELF_GIFT" });
    }

    const has = await client.query(
      `SELECT 1 FROM user_inventory WHERE user_id=$1 AND item_id=$2`,
      [target.id, item.id]
    );
    if (has.rowCount) {
      await client.query("ROLLBACK");
      return res.status(409).json({ ok: false, error: "RECIPIENT_HAS_ITEM" });
    }

    const sentToday = await giftsSentToday(client, sender.id);
    if (sentToday >= GIFT_DAILY_LIMIT) {
      await client.query("ROLLBACK");
      return res.status(429).json({ ok: false, error: "GIFT_DAILY_LIMIT", limit: GIFT_DAILY_LIMIT });
    }

    const points = Number(sender.points || 0);
    if (points < item.price) {
      await client.query("ROLLBACK");
      return res.status(402).json({ ok: false, error: "NOT_ENOUGH_POINTS", need: item.price, have: points });
    }

    const now = Date.now();
    await client.query(`UPDATE users SET points = points - $2 WHERE id=$1`, [sender.id, item.price]);

    const ins = await client.query(
      `INSERT INTO user_inventory(user_id, item_id, acquired_at) VALUES($1,$2,$3) ON CONFLICT DO NOTHING`,
      [target.id, item.id, now]
    );
    if (!ins.rowCount) {
      await client.query("ROLLBACK");
      return res.status(409).json({ ok: false, error: "RECIPIENT_HAS_ITEM" });
    }

    await client.query(
      `INSERT INTO gifts(from_user_id, from_nick, to_user_id, to_nick, item_id, price, message, created_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
      [sender.id, sender.nick, target.id, target.nick, item.id, item.price, message || null, now]
    );
    await client.query(
      `INSERT INTO points_log(user_id, delta, reason, created_at) VALUES($1,$2,$3,$4)`,
      [sender.id, -item.price, `gift:${item.id}:${target.nick}`, now]
    );

    await client.query("COMMIT");

    // aviso opcional no bate papo público (não pode quebrar o presente se falhar)
    if (GIFT_ANNOUNCE_IN_CHAT) {
      try {
        await pool.query(
          `INSERT INTO global_chat(id,sender_key,user_id,nick,xp,level,is_guest,message,big_emoji,created_at,frame)
           VALUES($1,'system:gift',NULL,'🎁 Loja',0,1,true,$2,NULL,$3,'none')`,
          ["gc_" + Math.random().toString(36).slice(2, 10), `${sender.nick} presenteou ${target.nick} com ${item.name} 🎁`, now]
        );
      } catch (e) {
        console.error("GIFT_ANNOUNCE_FAIL:", e);
      }
    }

    const row = await loadProfileRow(sender.id);
    res.json({
      ok: true,
      to: target.nick,
      item: { id: item.id, name: item.name, type: item.type },
      giftsLeftToday: Math.max(0, GIFT_DAILY_LIMIT - sentToday - 1),
      profile: buildProfileStatsRow(row),
    });
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch {}
    console.error("SHOP_GIFT_FAIL:", e);
    res.status(500).json({ ok: false, error: "SHOP_GIFT_FAIL" });
  } finally {
    client.release();
  }
});

// presentes que o jogador ainda não viu
app.get("/api/gifts/pending", auth, async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT id, from_nick, item_id, message, created_at FROM gifts
       WHERE to_user_id=$1 AND seen_at IS NULL ORDER BY created_at ASC LIMIT 20`,
      [req.user.id]
    );
    res.json({
      ok: true,
      gifts: r.rows.map((g) => {
        const it = SHOP_BY_ID.get(g.item_id) || {};
        return {
          id: Number(g.id),
          from: g.from_nick,
          message: g.message || "",
          created_at: Number(g.created_at || 0),
          item: {
            id: g.item_id, name: it.name || g.item_id, type: it.type || "", emoji: it.emoji || "",
            key: it.key || "", file: it.file || "", frame: it.frame || null, text: it.text || "",
            rarity: it.rarity || "common",
          },
        };
      }),
    });
  } catch (e) {
    console.error("GIFTS_PENDING_FAIL:", e);
    res.status(500).json({ ok: false, error: "GIFTS_PENDING_FAIL" });
  }
});

app.post("/api/gifts/seen", auth, async (req, res) => {
  try {
    // com "ids" marca só os presentes já abertos; sem "ids" marca todos (compatível com a versão antiga)
    const ids = Array.isArray(req.body && req.body.ids)
      ? req.body.ids.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0).slice(0, 50)
      : null;
    if (ids && ids.length) {
      await pool.query(
        `UPDATE gifts SET seen_at=$2 WHERE to_user_id=$1 AND seen_at IS NULL AND id = ANY($3::bigint[])`,
        [req.user.id, Date.now(), ids]
      );
    } else if (!ids) {
      await pool.query(`UPDATE gifts SET seen_at=$2 WHERE to_user_id=$1 AND seen_at IS NULL`, [req.user.id, Date.now()]);
    }
    res.json({ ok: true });
  } catch (e) {
    console.error("GIFTS_SEEN_FAIL:", e);
    res.status(500).json({ ok: false, error: "GIFTS_SEEN_FAIL" });
  }
});

// log de presentes para o admin: GET /api/admin/gifts?limit=100
app.get("/api/admin/gifts", authOptional, requireAdminOrMaster, async (req, res) => {
  try {
    const limit = Math.max(1, Math.min(Number(req.query.limit) || 100, 500));
    const r = await pool.query(
      `SELECT id, from_nick, to_nick, item_id, price, message, created_at, seen_at
       FROM gifts ORDER BY created_at DESC LIMIT $1`,
      [limit]
    );
    res.json({
      ok: true,
      gifts: r.rows.map((g) => ({
        id: Number(g.id),
        from: g.from_nick,
        to: g.to_nick,
        item_id: g.item_id,
        item_name: (SHOP_BY_ID.get(g.item_id) || {}).name || g.item_id,
        price: Number(g.price || 0),
        message: g.message || "",
        created_at: Number(g.created_at || 0),
        seen: g.seen_at != null,
      })),
    });
  } catch (e) {
    console.error("ADMIN_GIFTS_FAIL:", e);
    res.status(500).json({ ok: false, error: "ADMIN_GIFTS_FAIL" });
  }
});

app.post("/api/shop/equip", auth, async (req, res) => {
  try {
    const slot = String(req.body?.slot || "").toLowerCase();
    const id = req.body?.id == null ? null : String(req.body.id);
    const COL = { avatar: "avatar", frame: "frame", color: "name_color", badge: "badge", title: "title", bg: "profile_bg" };
    if (!COL[slot]) return res.status(400).json({ ok: false, error: "INVALID_SLOT" });

    let value;
    if (id === null || id === "avatar:level-1-1") {
      // tirar o item equipado: avatar volta pro base, moldura vira "none", o resto fica vazio
      value = slot === "avatar" ? BASE_AVATAR : slot === "frame" ? "none" : null;
    } else {
      const item = SHOP_BY_ID.get(id);
      if (!item || item.type !== slot) return res.status(400).json({ ok: false, error: "INVALID_ITEM" });
      if (!(await userOwns(req.user.id, item.id))) {
        return res.status(403).json({ ok: false, error: "NOT_OWNED" });
      }
      value = slot === "avatar" ? item.file : item.key;
    }

    await pool.query(`UPDATE users SET ${COL[slot]}=$2 WHERE id=$1`, [req.user.id, value]);
    const row = await loadProfileRow(req.user.id);
    res.json({ ok: true, profile: buildProfileStatsRow(row) });
  } catch (e) {
    console.error("SHOP_EQUIP_FAIL:", e);
    res.status(500).json({ ok: false, error: "SHOP_EQUIP_FAIL" });
  }
});

/* ---------- DESAFIOS ---------- */

async function loadChallengeContext(userId) {
  const now = Date.now();
  const today = dayKey(now);
  const yesterday = dayKey(now - 86400000);
  const wk = weekRange(today);

  const [u, d, w, loginDays, buys, claims] = await Promise.all([
    pool.query(`SELECT xp, points, login_streak, login_streak_day FROM users WHERE id=$1 LIMIT 1`, [userId]),
    pool.query(
      `SELECT downloads, favorites, themes, youtube, chat FROM daily_stats WHERE user_id=$1 AND day=$2`,
      [userId, today]
    ),
    pool.query(
      `SELECT COALESCE(SUM(downloads),0) AS downloads, COALESCE(SUM(favorites),0) AS favorites,
              COALESCE(SUM(themes),0) AS themes, COALESCE(SUM(youtube),0) AS youtube,
              COALESCE(SUM(chat),0) AS chat
         FROM daily_stats WHERE user_id=$1 AND day>=$2 AND day<=$3`,
      [userId, wk.start, wk.end]
    ),
    pool.query(
      `SELECT COUNT(*) AS c FROM challenge_claims
        WHERE user_id=$1 AND challenge_id='daily_login' AND period_key>=$2 AND period_key<=$3`,
      [userId, wk.start, wk.end]
    ),
    pool.query(`SELECT COUNT(*) AS c FROM points_log WHERE user_id=$1 AND reason LIKE 'buy:%'`, [userId]),
    pool.query(
      `SELECT challenge_id, period_key FROM challenge_claims
        WHERE user_id=$1 AND (period_key=$2 OR period_key=$3 OR period_key='once')`,
      [userId, today, wk.start]
    ),
  ]);

  const toNums = (row) => Object.fromEntries(Object.entries(row || {}).map(([k, v]) => [k, Number(v || 0)]));
  const user = u.rows[0] || {};
  const streak = Number(user.login_streak || 0);
  const streakDay = user.login_streak_day || "";
  let nextStreak = 1;
  if (streakDay === today) nextStreak = streak;
  else if (streakDay === yesterday) nextStreak = streak + 1;

  return {
    now, today, yesterday, wk,
    user,
    streak, streakDay, nextStreak,
    daily: toNums(d.rows[0]),
    weekly: toNums(w.rows[0]),
    loginDays: Number(loginDays.rows[0]?.c || 0),
    purchases: Number(buys.rows[0]?.c || 0),
    level: xpToLevel(Number(user.xp || 0)),
    claimed: new Set(claims.rows.map((r) => `${r.challenge_id}|${r.period_key}`)),
  };
}

function challengePeriodKey(def, ctx) {
  if (def.period === "daily") return ctx.today;
  if (def.period === "weekly") return ctx.wk.start;
  return "once";
}

function challengeProgress(def, ctx) {
  if (def.kind === "login") return 1;
  if (def.kind === "loginDays") return ctx.loginDays;
  if (def.kind === "level") return ctx.level;
  if (def.kind === "purchases") return ctx.purchases;
  if (def.stat) return Number((def.period === "weekly" ? ctx.weekly : ctx.daily)[def.stat] || 0);
  return 0;
}

function challengeReward(def, ctx) {
  if (def.id === "daily_login") return def.reward + streakBonus(ctx.nextStreak);
  return def.reward;
}

app.get("/api/challenges", auth, async (req, res) => {
  try {
    const ctx = await loadChallengeContext(req.user.id);

    // limpeza leve dos contadores antigos
    if (Math.random() < 0.05) {
      pool.query(`DELETE FROM daily_stats WHERE day < $1`, [dayKey(ctx.now - 20 * 86400000)]).catch(() => {});
    }

    const list = CHALLENGES.map((def) => {
      const key = challengePeriodKey(def, ctx);
      const claimed = ctx.claimed.has(`${def.id}|${key}`);
      const progress = Math.min(challengeProgress(def, ctx), def.need);
      return {
        id: def.id, period: def.period, title: def.title, desc: def.desc,
        need: def.need, progress, reward: challengeReward(def, ctx),
        claimed, claimable: !claimed && progress >= def.need,
      };
    });

    res.json({
      ok: true,
      points: Number(ctx.user.points || 0),
      streak: ctx.streakDay === ctx.today || ctx.streakDay === ctx.yesterday ? ctx.streak : 0,
      today: ctx.today,
      challenges: list,
    });
  } catch (e) {
    console.error("CHALLENGES_FAIL:", e);
    res.status(500).json({ ok: false, error: "CHALLENGES_FAIL" });
  }
});

app.post("/api/challenges/claim", auth, async (req, res) => {
  const def = CHALLENGES.find((c) => c.id === String(req.body?.id || ""));
  if (!def) return res.status(400).json({ ok: false, error: "INVALID_CHALLENGE" });

  const client = await pool.connect();
  try {
    const ctx = await loadChallengeContext(req.user.id);
    const key = challengePeriodKey(def, ctx);

    if (ctx.claimed.has(`${def.id}|${key}`)) {
      return res.status(409).json({ ok: false, error: "ALREADY_CLAIMED" });
    }
    if (challengeProgress(def, ctx) < def.need) {
      return res.status(400).json({ ok: false, error: "NOT_COMPLETED" });
    }

    const reward = challengeReward(def, ctx);

    await client.query("BEGIN");
    const ins = await client.query(
      `INSERT INTO challenge_claims(user_id, challenge_id, period_key, claimed_at)
       VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING 1`,
      [req.user.id, def.id, key, Date.now()]
    );
    if (!ins.rowCount) {
      await client.query("ROLLBACK");
      return res.status(409).json({ ok: false, error: "ALREADY_CLAIMED" });
    }

    let streak = ctx.streak;
    if (def.id === "daily_login") {
      streak = ctx.nextStreak;
      await client.query(
        `UPDATE users SET points = points + $2, login_streak=$3, login_streak_day=$4 WHERE id=$1`,
        [req.user.id, reward, streak, ctx.today]
      );
    } else {
      await client.query(`UPDATE users SET points = points + $2 WHERE id=$1`, [req.user.id, reward]);
    }
    await client.query(
      `INSERT INTO points_log(user_id, delta, reason, created_at) VALUES($1,$2,$3,$4)`,
      [req.user.id, reward, `challenge:${def.id}`, Date.now()]
    );
    await client.query("COMMIT");

    const p = await pool.query(`SELECT points FROM users WHERE id=$1`, [req.user.id]);
    res.json({ ok: true, reward, points: Number(p.rows[0]?.points || 0), streak, id: def.id });
  } catch (e) {
    try { await client.query("ROLLBACK"); } catch {}
    console.error("CHALLENGE_CLAIM_FAIL:", e);
    res.status(500).json({ ok: false, error: "CHALLENGE_CLAIM_FAIL" });
  } finally {
    client.release();
  }
});

/* ---------- ADMIN: dar / definir pontos ---------- */
// body: { nick, add: 100 }  ou  { nick, points: 500 }
app.post("/api/admin/set-points", authOptional, requireAdminOrMaster, async (req, res) => {
  try {
    const nick = String(req.body?.nick || "").trim();
    if (!nick) return res.status(400).json({ ok: false, error: "NICK_REQUIRED" });

    const hasAdd = req.body?.add !== undefined && req.body?.add !== null && req.body?.add !== "";
    const n = Number(hasAdd ? req.body.add : req.body?.points);
    if (!Number.isFinite(n)) return res.status(400).json({ ok: false, error: "INVALID_POINTS" });

    const r = hasAdd
      ? await pool.query(
          `UPDATE users SET points = GREATEST(0, COALESCE(points,0) + $1) WHERE LOWER(nick)=LOWER($2) RETURNING id, nick, points`,
          [Math.trunc(n), nick]
        )
      : await pool.query(
          `UPDATE users SET points = GREATEST(0, $1) WHERE LOWER(nick)=LOWER($2) RETURNING id, nick, points`,
          [Math.trunc(n), nick]
        );
    if (!r.rowCount) return res.status(404).json({ ok: false, error: "USER_NOT_FOUND" });

    await pool.query(
      `INSERT INTO points_log(user_id, delta, reason, created_at) VALUES($1,$2,$3,$4)`,
      [r.rows[0].id, Math.trunc(n), hasAdd ? "admin:add" : "admin:set", Date.now()]
    );
    res.json({ ok: true, user: { ...r.rows[0], points: Number(r.rows[0].points || 0) } });
  } catch (e) {
    console.error("SET_POINTS_FAIL:", e);
    res.status(500).json({ ok: false, error: "SET_POINTS_FAIL" });
  }
});


app.post("/api/change-password", auth, async (req, res) => {
  try {
    const currentPassword = (req.body?.currentPassword || "").toString();
    const newPassword = (req.body?.newPassword || "").toString();

    if (!currentPassword) return res.status(400).json({ ok: false, error: "CURRENT_PASSWORD_REQUIRED" });
    if (!newPassword || newPassword.length < 6) return res.status(400).json({ ok: false, error: "NEW_PASSWORD_MIN_6" });

    const r = await pool.query(`SELECT id, password_hash FROM users WHERE id=$1 LIMIT 1`, [req.user.id]);
    if (r.rowCount === 0) return res.status(404).json({ ok: false, error: "NOT_FOUND" });

    const user = r.rows[0];
    const match = await bcrypt.compare(currentPassword, user.password_hash);
    if (!match) return res.status(401).json({ ok: false, error: "CURRENT_PASSWORD_INVALID" });

    const hash = await bcrypt.hash(newPassword, 10);
    await pool.query(
      `UPDATE users
       SET password_hash=$2,
           password_temp=false,
           password_temp_set_at=NULL
       WHERE id=$1`,
      [req.user.id, hash]
    );

    return res.json({ ok: true });
  } catch (e) {
    console.error("CHANGE_PASSWORD_FAIL:", e);
    return res.status(500).json({ ok: false, error: "CHANGE_PASSWORD_FAIL" });
  }
});

app.post("/api/forgot-password-request", async (req, res) => {
  try {
    const nick = (req.body?.nick || "").toString().trim();
    if (!nick) return res.status(400).json({ ok: false, error: "NICK_REQUIRED" });

    const userR = await pool.query(
      `SELECT id, nick FROM users WHERE LOWER(nick)=LOWER($1) LIMIT 1`,
      [nick]
    );
    if (userR.rowCount === 0) return res.status(404).json({ ok: false, error: "NOT_FOUND" });

    const user = userR.rows[0];
    const chat = await getOrCreateActiveChat(user.id);
    const now = Date.now();
    const recent = await pool.query(
      `SELECT created_at FROM chat_messages
       WHERE chat_id=$1 AND sender='user' AND message LIKE '🔐 RECUPERAR_SENHA:%'
       ORDER BY created_at DESC LIMIT 1`,
      [chat.id]
    );
    if (recent.rowCount > 0) {
      const lastAt = Number(recent.rows[0].created_at || 0);
      if (now - lastAt < 5 * 60 * 1000) {
        return res.json({ ok: true, sent: false, waitMs: 5 * 60 * 1000 - (now - lastAt) });
      }
    }

    const msgId = "m_" + Math.random().toString(36).slice(2, 10);
    const text = `🔐 RECUPERAR_SENHA: ${user.nick}`;
    await pool.query(
      `INSERT INTO chat_messages(id,chat_id,sender,message,created_at)
       VALUES($1,$2,'user',$3,$4)`,
      [msgId, chat.id, text, now]
    );
    await pool.query(`UPDATE chats SET last_activity_at=$1 WHERE id=$2`, [now, chat.id]);

    return res.json({ ok: true, sent: true, chatId: chat.id, nick: user.nick });
  } catch (e) {
    console.error("FORGOT_PASSWORD_REQUEST_FAIL:", e);
    return res.status(500).json({ ok: false, error: "FORGOT_PASSWORD_REQUEST_FAIL" });
  }
});

app.get(
  "/api/admin/find-user-by-nick",
  authOptional,
  requireAdminOrMaster,
  async (req, res) => {
    try {
      const nick = (req.query?.nick || "").toString().trim();
      if (!nick) return res.status(400).json({ ok: false, error: "NICK_REQUIRED" });

      const r = await pool.query(
        `SELECT id,nick,xp,premium,points,password_temp,created_at,last_login_at
         FROM users
         WHERE LOWER(nick)=LOWER($1)
         LIMIT 1`,
        [nick]
      );
      if (r.rowCount === 0) return res.status(404).json({ ok: false, error: "NOT_FOUND" });

      const row = r.rows[0];
      return res.json({
        ok: true,
        user: {
          id: row.id,
          nick: row.nick,
          xp: Number(row.xp || 0),
          points: Number(row.points || 0),
          premium: !!row.premium,
          password_temp: !!row.password_temp,
          created_at: Number(row.created_at || 0),
          last_login_at: Number(row.last_login_at || 0),
        }
      });
    } catch (e) {
      console.error("ADMIN_FIND_USER_FAIL:", e);
      return res.status(500).json({ ok: false, error: "ADMIN_FIND_USER_FAIL" });
    }
  }
);

app.post(
  "/api/admin/reset-password-temp",
  authOptional,
  requireAdminOrMaster,
  async (req, res) => {
    try {
      const nick = (req.body?.nick || "").toString().trim();
      let tempPassword = (req.body?.tempPassword || "").toString().trim();
      if (!nick) return res.status(400).json({ ok: false, error: "NICK_REQUIRED" });

      const r = await pool.query(`SELECT id,nick FROM users WHERE LOWER(nick)=LOWER($1) LIMIT 1`, [nick]);
      if (r.rowCount === 0) return res.status(404).json({ ok: false, error: "NOT_FOUND" });
      const user = r.rows[0];

      if (!tempPassword) {
        const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
        tempPassword = Array.from({ length: 10 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
      }

      const hash = await bcrypt.hash(tempPassword, 10);
      await pool.query(
        `UPDATE users
         SET password_hash=$2,
             password_temp=true,
             password_temp_set_at=$3
         WHERE id=$1`,
        [user.id, hash, Date.now()]
      );

      return res.json({ ok: true, nick: user.nick, tempPassword });
    } catch (e) {
      console.error("ADMIN_RESET_PASSWORD_TEMP_FAIL:", e);
      return res.status(500).json({ ok: false, error: "ADMIN_RESET_PASSWORD_TEMP_FAIL" });
    }
  }
);


app.get("/api/recovery-chat/:nick", async (req, res) => {
  try {
    const nick = (req.params.nick || "").toString().trim();
    if (!nick) return res.status(400).json({ ok: false, error: "NICK_REQUIRED" });

    const userR = await pool.query(
      `SELECT id, nick, password_temp FROM users WHERE LOWER(nick)=LOWER($1) LIMIT 1`,
      [nick]
    );
    if (userR.rowCount === 0) return res.status(404).json({ ok: false, error: "NOT_FOUND" });

    const user = userR.rows[0];
    const now = Date.now();

    const chatR = await pool.query(
      `SELECT id
         FROM chats
        WHERE user_id=$1
          AND expires_at >= $2
        ORDER BY last_activity_at DESC, created_at DESC
        LIMIT 1`,
      [user.id, now]
    );

    if (chatR.rowCount === 0) {
      return res.json({ ok: true, nick: user.nick, passwordTemp: !!user.password_temp, messages: [] });
    }

    const chatId = chatR.rows[0].id;
    const reqR = await pool.query(
      `SELECT created_at
         FROM chat_messages
        WHERE chat_id=$1
          AND sender='user'
          AND message LIKE '🔐 RECUPERAR_SENHA:%'
        ORDER BY created_at DESC
        LIMIT 1`,
      [chatId]
    );

    if (reqR.rowCount === 0) {
      return res.json({ ok: true, nick: user.nick, passwordTemp: !!user.password_temp, messages: [] });
    }

    const since = Number(reqR.rows[0].created_at || 0);
    const msgs = await pool.query(
      `SELECT sender, message, created_at
         FROM chat_messages
        WHERE chat_id=$1
          AND created_at >= $2
        ORDER BY created_at ASC`,
      [chatId, since]
    );

    const messages = msgs.rows.map((m) => {
      const raw = String(m.message || "");
      return {
        sender: m.sender,
        message: raw.startsWith("🔐 RECUPERAR_SENHA:")
          ? "Pedido de recuperação enviado. Aguarde a resposta do administrador."
          : raw,
        created_at: Number(m.created_at || 0),
      };
    });

    return res.json({
      ok: true,
      nick: user.nick,
      passwordTemp: !!user.password_temp,
      messages,
    });
  } catch (e) {
    console.error("RECOVERY_CHAT_GET_FAIL:", e);
    return res.status(500).json({ ok: false, error: "RECOVERY_CHAT_GET_FAIL" });
  }
});


/* =========================
   GAMES
========================= */

app.get("/api/games", async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT * FROM games ORDER BY created_at DESC`
    );
    res.json({ ok: true, games: r.rows });
  } catch (e) {
    console.error("GAMES_GET_FAIL:", e);
    res.status(500).json({ ok: false, error: "GAMES_GET_FAIL" });
  }
});



/* =========================
   RANKING (TOP XP)
========================= */

app.get("/api/ranking", async (req, res) => {
  try {
    const limit = Math.min(100, Math.max(1, Number(req.query?.limit || 50) || 50));
    const r = await pool.query(
      `SELECT nick, xp, premium, avatar, frame
         FROM users
         ORDER BY xp DESC, created_at ASC
         LIMIT $1`,
      [limit]
    );

    const ranking = r.rows.map((row, i) => {
      const xp = Number(row.xp || 0);
      const level = xpToLevel(xp);
      return {
        pos: i + 1,
        nick: row.nick,
        xp,
        level,
        avatar: normalizeAvatarFilename(row.avatar, level),
        frame: normalizeFrame(row.frame),
        premium: !!row.premium,
      };
    });

    res.json({ ok: true, ranking });
  } catch (e) {
    console.error("RANKING_FAIL:", e);
    res.status(500).json({ ok: false, error: "RANKING_FAIL" });
  }
});

// Contador global real de downloads por arquivo
app.post("/api/games/download", async (req, res) => {
  try {
    const link = (req.body?.link || "").toString().trim();
    const title = (req.body?.title || "").toString().trim();

    if (!link)
      return res.status(400).json({ ok: false, error: "LINK_REQUIRED" });

    let r = await pool.query(
      `UPDATE games
          SET downloads = COALESCE(downloads, 0) + 1
        WHERE link = $1
        RETURNING id, link, downloads`,
      [link]
    );

    if (r.rowCount === 0 && title) {
      r = await pool.query(
        `UPDATE games
            SET downloads = COALESCE(downloads, 0) + 1
          WHERE LOWER(title) = LOWER($1)
          RETURNING id, link, downloads`,
        [title]
      );
    }

    if (r.rowCount === 0)
      return res.status(404).json({ ok: false, error: "GAME_NOT_FOUND" });

    return res.json({
      ok: true,
      link: r.rows[0].link,
      downloads: Number(r.rows[0].downloads || 0)
    });
  } catch (e) {
    console.error("GAME_DOWNLOAD_COUNT_FAIL:", e);
    return res.status(500).json({ ok: false, error: "GAME_DOWNLOAD_COUNT_FAIL" });
  }
});


/* =========================
   PROMOS (Shopee affiliate)
========================= */

app.get("/api/promos", async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT id, name, image, link, price_old, price_new, created_at
       FROM promos ORDER BY created_at DESC`
    );
    res.json({ ok: true, promos: r.rows });
  } catch (e) {
    console.error("PROMOS_GET_FAIL:", e);
    res.status(500).json({ ok: false, error: "PROMOS_GET_FAIL" });
  }
});

/* 🔥 ADMIN ROUTES (AGORA SUPER ADMIN TOTAL) */

// Limpar jogos
app.post(
  "/api/admin/clear-games",
  authOptional,
  requireAdminOrMaster,
  async (req, res) => {
    try {
      await pool.query(`DELETE FROM games`);
      res.json({ ok: true });
    } catch (e) {
      console.error("CLEAR_GAMES_FAIL:", e);
      res.status(500).json({ ok: false });
    }
  }
);

// Criar ou atualizar jogo
app.post(
  "/api/admin/games",
  authOptional,
  requireAdminOrMaster,
  async (req, res) => {
    try {
      const body = req.body || {};
      const title = (body.title || "").toString().trim();
      const link = (body.link || "").toString().trim();
      const image = (body.image || "").toString().trim();
      const category = (body.category || "").toString().trim();
      const description = (body.description || "").toString().trim();
      const trailerUrl = (body.trailer_url || body.trailerUrl || body.trailer || "").toString().trim();
      const premium = !!body.premium;

      if (!title || !link)
        return res.status(400).json({
          ok: false,
          error: "title e link obrigatórios"
        });

      const id = "g_" + Math.random().toString(36).slice(2, 10);

      await pool.query(
        `
        INSERT INTO games(id,title,link,image,category,description,trailer_url,premium,created_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
        ON CONFLICT (link) DO UPDATE
        SET title = EXCLUDED.title,
            image = EXCLUDED.image,
            category = EXCLUDED.category,
            description = EXCLUDED.description,
            trailer_url = EXCLUDED.trailer_url,
            premium = EXCLUDED.premium
        `,
        [id, title, link, image, category, description, trailerUrl, premium, Date.now()]
      );

      res.json({ ok: true });

    } catch (e) {
      console.error("ADMIN_GAMES_FAIL:", e);
      res.status(500).json({ ok: false });
    }
  }
);

// Deletar jogo
app.post(
  "/api/admin/games/delete",
  authOptional,
  requireAdminOrMaster,
  async (req, res) => {
    try {
      const { link } = req.body || {};
      if (!link)
        return res.status(400).json({
          ok: false,
          error: "link obrigatório"
        });

      await pool.query(
        `DELETE FROM games WHERE link=$1`,
        [String(link).trim()]
      );

      res.json({ ok: true });

    } catch (e) {
      console.error("DELETE_GAME_FAIL:", e);
      res.status(500).json({ ok: false });
    }
  }
);

// Criar promoção
app.post(
  "/api/admin/promos",
  authOptional,
  requireAdminOrMaster,
  async (req, res) => {
    try {
      const body = req.body || {};
      const name = (body.name || "").toString().trim();
      const image = (body.image || "").toString().trim();
      const link = (body.link || "").toString().trim();
      const priceOld = (body.price_old || "").toString().trim();
      const priceNew = (body.price_new || "").toString().trim();

      if (!name || !link)
        return res.status(400).json({ ok: false, error: "name e link obrigatórios" });

      const id = "promo_" + Math.random().toString(36).slice(2, 10);

      await pool.query(
        `
        INSERT INTO promos(id,name,image,link,price_old,price_new,created_at)
        VALUES($1,$2,$3,$4,$5,$6,$7)
        ON CONFLICT (link) DO UPDATE
        SET name = EXCLUDED.name,
            image = EXCLUDED.image,
            price_old = EXCLUDED.price_old,
            price_new = EXCLUDED.price_new
        `,
        [id, name, image, link, priceOld, priceNew, Date.now()]
      );

      res.json({ ok: true });
    } catch (e) {
      console.error("ADMIN_PROMOS_FAIL:", e);
      res.status(500).json({ ok: false });
    }
  }
);

// Deletar promoção
app.post(
  "/api/admin/promos/delete",
  authOptional,
  requireAdminOrMaster,
  async (req, res) => {
    try {
      const { id } = req.body || {};
      if (!id)
        return res.status(400).json({ ok: false, error: "id obrigatório" });

      await pool.query(`DELETE FROM promos WHERE id=$1`, [String(id).trim()]);
      res.json({ ok: true });
    } catch (e) {
      console.error("DELETE_PROMO_FAIL:", e);
      res.status(500).json({ ok: false });
    }
  }
);

/* =========================
   TOKENS + PREMIUM
========================= */

app.post(
  "/api/admin/tokens",
  authOptional,
  requireAdminOrMaster,
  async (req, res) => {
    try {
      const { days = 30 } = req.body || {};
      const now = Date.now();
      const expiresAt = now + Number(days) * 24 * 60 * 60 * 1000;

      const token =
        "TFX-" +
        Math.random().toString(36).toUpperCase().slice(2, 8) +
        "-" +
        Math.random().toString(36).toUpperCase().slice(2, 8);

      await pool.query(
        `INSERT INTO tokens(token,created_at,expires_at,used_by,used_at)
         VALUES($1,$2,$3,NULL,NULL)`,
        [token, now, expiresAt]
      );

      res.json({ ok: true, token, expiresAt });

    } catch (e) {
      console.error("TOKEN_CREATE_FAIL:", e);
      res.status(500).json({ ok: false });
    }
  }
);

app.post("/api/validar-token", auth, async (req, res) => {
  const client = await pool.connect();
  try {
    const token = (req.body?.token || "").toString().trim().toUpperCase();
    const userId = req.user.id;

    if (!token || !userId) {
      return res.status(400).json({ ok: false, reason: "TOKEN_OU_USUARIO_INVALIDO" });
    }

    await client.query("BEGIN");

    const userResult = await client.query(
      `SELECT id, nick FROM users WHERE id=$1 LIMIT 1`,
      [userId]
    );

    if (userResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.json({ ok: false, reason: "USUARIO_NAO_ENCONTRADO" });
    }

    const tokenResult = await client.query(
      `SELECT * FROM tokens WHERE token=$1 LIMIT 1`,
      [token]
    );

    if (tokenResult.rowCount === 0) {
      await client.query("ROLLBACK");
      return res.json({ ok: false, reason: "TOKEN_INEXISTENTE" });
    }

    const t = tokenResult.rows[0];
    const now = Date.now();

    if (now > Number(t.expires_at)) {
      await client.query("ROLLBACK");
      return res.json({ ok: false, reason: "TOKEN_EXPIRADO" });
    }

    if (t.used_by) {
      await client.query("ROLLBACK");
      return res.json({ ok: false, reason: "TOKEN_JA_USADO" });
    }

    await client.query(
      `UPDATE tokens SET used_by=$1, used_at=$2 WHERE token=$3`,
      [userId, now, token]
    );

    await client.query(
      `UPDATE users
       SET premium = true,
           premium_since = $2,
           premium_until = $3,
           premium_token_used = $4,
           premium_removed_at = NULL,
           premium_removed_by = NULL
       WHERE id = $1`,
      [userId, now, Number(t.expires_at), token]
    );

    await client.query("COMMIT");
    return res.json({ ok: true, valid: true, premiumUntil: Number(t.expires_at) });
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("VALIDAR_TOKEN_FAIL:", e);
    return res.status(500).json({ ok: false, reason: "VALIDAR_TOKEN_FAIL" });
  } finally {
    client.release();
  }
});

app.get("/api/is-premium/:userId", async (req, res) => {
  try {
    await cleanupExpiredPremiumAccounts();
    const r = await pool.query(
      `SELECT premium, premium_until FROM users WHERE id=$1 LIMIT 1`,
      [req.params.userId]
    );

    const row = r.rows[0];
    const premium = !!(row && row.premium && (!row.premium_until || Number(row.premium_until) > Date.now()));
    res.json({ ok: true, premium, premiumUntil: row?.premium_until || null });
  } catch (e) {
    console.error("IS_PREMIUM_FAIL:", e);
    res.status(500).json({ ok: false, premium: false });
  }
});

app.get("/api/total-premium", async (req, res) => {
  try {
    await cleanupExpiredPremiumAccounts();
    const now = Date.now();
    const r = await pool.query(
      `SELECT COUNT(*)::int AS total
       FROM users
       WHERE premium = true
         AND (premium_until IS NULL OR premium_until > $1)`,
      [now]
    );

    res.json({ ok: true, totalPremium: Number(r.rows[0]?.total || 0) });
  } catch (e) {
    console.error("TOTAL_PREMIUM_FAIL:", e);
    res.status(500).json({ ok: false, totalPremium: 0 });
  }
});

app.get(
  "/api/admin/premium-users",
  authOptional,
  requireAdminOrMaster,
  async (req, res) => {
    try {
      await cleanupExpiredPremiumAccounts();
      const now = Date.now();
      const r = await pool.query(
        `SELECT id AS user_id,
                nick,
                xp,
                premium_since AS since,
                premium_until AS expires_at,
                premium_token_used AS token_used,
                premium_removed_at AS removed_at,
                premium_removed_by AS removed_by,
                false AS orphan
         FROM users
         WHERE premium = true
           AND (premium_until IS NULL OR premium_until > $1)
         ORDER BY premium_since DESC NULLS LAST, created_at DESC`,
        [now]
      );

      const premiumUsers = r.rows.map((row) => ({
        ...row,
        token_masked: maskToken(row.token_used),
      }));

      res.json({
        ok: true,
        totalPremium: premiumUsers.length,
        premiumUsers,
        users: premiumUsers,
        removedPremiumUsers: [],
      });
    } catch (e) {
      console.error("ADMIN_PREMIUM_USERS_FAIL:", e);
      res.status(500).json({ ok: false, error: "ADMIN_PREMIUM_USERS_FAIL" });
    }
  }
);

app.post(
  "/api/admin/premium-users/remove",
  authOptional,
  requireAdminOrMaster,
  async (req, res) => {
    const client = await pool.connect();
    try {
      const userId = (req.body?.userId || req.body?.id || "").toString().trim();
      if (!userId) {
        return res.status(400).json({ ok: false, error: "USER_ID_REQUIRED" });
      }

      const removedBy = req.user?.nick === MASTER_NICK ? MASTER_NICK : "admin_key";
      const now = Date.now();
      await client.query("BEGIN");

      const userUpdate = await client.query(
        `UPDATE users
         SET premium = false,
             premium_removed_at = $2,
             premium_removed_by = $3
         WHERE id = $1
         RETURNING id, nick`,
        [userId, now, removedBy]
      );

      await client.query("COMMIT");
      res.json({
        ok: true,
        removed: true,
        userId,
        nick: userUpdate.rows[0]?.nick || null,
      });
    } catch (e) {
      await client.query("ROLLBACK").catch(() => {});
      console.error("ADMIN_REMOVE_PREMIUM_FAIL:", e);
      res.status(500).json({ ok: false, error: "ADMIN_REMOVE_PREMIUM_FAIL" });
    } finally {
      client.release();
    }
  }
);


app.post(
  "/api/admin/premium-reset-all",
  authOptional,
  requireAdminOrMaster,
  async (req, res) => {
    const client = await pool.connect();
    try {
      const removedBy = req.user?.nick === MASTER_NICK ? MASTER_NICK : "admin_key";
      const now = Date.now();
      await client.query("BEGIN");

      const usersReset = await client.query(
        `UPDATE users
         SET premium = false,
             premium_since = NULL,
             premium_until = NULL,
             premium_token_used = NULL,
             premium_removed_at = $1,
             premium_removed_by = $2
         WHERE premium = true`,
        [now, removedBy]
      );

      const legacyCleared = await client.query(`DELETE FROM premium_users`);

      await client.query("COMMIT");
      res.json({
        ok: true,
        reset: true,
        usersUpdated: usersReset.rowCount || 0,
        legacyDeleted: legacyCleared.rowCount || 0,
      });
    } catch (e) {
      await client.query("ROLLBACK").catch(() => {});
      console.error("ADMIN_PREMIUM_RESET_ALL_FAIL:", e);
      res.status(500).json({ ok: false, error: "ADMIN_PREMIUM_RESET_ALL_FAIL" });
    } finally {
      client.release();
    }
  }
);


/* =========================
   SITE STATS (HOME)
========================= */

app.get("/api/site-stats", async (req, res) => {
  try {
    const users = await pool.query(`
      SELECT
        COALESCE(SUM(downloads_count),0)::bigint AS downloads,
        COALESCE(SUM(favorites_count),0)::bigint AS favorites,
        COALESCE(SUM(themes_count),0)::bigint AS themes,
        COALESCE(SUM(youtube_count),0)::bigint AS youtube
      FROM users
    `);

    const games = await pool.query(`SELECT COUNT(*)::int AS total FROM games`);
    const visits = await pool.query(`SELECT value::bigint AS count FROM site_stats WHERE key='visits' LIMIT 1`);

    const row = users.rows[0] || {};
    res.json({
      ok: true,
      stats: {
        downloads: Number(row.downloads || 0),
        favorites: Number(row.favorites || 0),
        themes: Number(row.themes || 0),
        youtube: Number(row.youtube || 0),
        games: Number(games.rows[0]?.total || 0),
        visits: Number(visits.rows[0]?.count || 0)
      }
    });
  } catch (e) {
    console.error("SITE_STATS_FAIL:", e);
    res.status(500).json({ ok: false, error: "SITE_STATS_FAIL" });
  }
});

/* =========================
   VISITAS (CONTADOR REAL)
========================= */

// Incrementa 1 visita por sessão (o front já evita duplicar).
// Retorna { ok:true, count: <total> }
app.post("/api/visits", async (req, res) => {
  try {
    const r = await pool.query(`
      INSERT INTO site_stats(key, value)
      VALUES('visits', 1)
      ON CONFLICT (key) DO UPDATE
      SET value = site_stats.value + 1
      RETURNING value::bigint AS count
    `);

    const count = Number(r.rows[0]?.count || 0);
    res.json({ ok: true, count });
  } catch (e) {
    console.error("VISITS_POST_FAIL:", e);
    res.status(500).json({ ok: false, error: "VISITS_POST_FAIL" });
  }
});

// Apenas consulta o total
app.get("/api/visits", async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT value::bigint AS count FROM site_stats WHERE key='visits' LIMIT 1`
    );
    const count = Number(r.rows[0]?.count || 0);
    res.json({ ok: true, count });
  } catch (e) {
    console.error("VISITS_GET_FAIL:", e);
    res.status(500).json({ ok: false, error: "VISITS_GET_FAIL" });
  }
});

/* =========================
   VISITANTES / ONLINE
========================= */

app.post("/api/visitor", authOptional, async (req, res) => {
  try {
    const now = Date.now();
    const visitorKey = getVisitorKey(req);
    const nick = req.user?.nick || "Visitante";
    const userId = req.user?.id || null;

    let xp = 0;
    if (userId) {
      const ur = await pool.query(`SELECT xp FROM users WHERE id=$1 LIMIT 1`, [userId]);
      xp = Number(ur.rows[0]?.xp || 0);
    }

    await pool.query(
      `INSERT INTO site_visitors(visitor_key,user_id,nick,xp,is_guest,first_seen_at,last_seen_at)
       VALUES($1,$2,$3,$4,$5,$6,$6)
       ON CONFLICT (visitor_key) DO UPDATE
       SET user_id = EXCLUDED.user_id,
           nick = EXCLUDED.nick,
           xp = EXCLUDED.xp,
           is_guest = EXCLUDED.is_guest,
           last_seen_at = EXCLUDED.last_seen_at`,
      [visitorKey, userId, nick, xp, !userId, now]
    );

    res.json({ ok: true });
  } catch (e) {
    console.error("VISITOR_POST_FAIL:", e);
    res.status(500).json({ ok: false, error: "VISITOR_POST_FAIL" });
  }
});

app.get("/api/visitors", async (req, res) => {
  try {
    const now = Date.now();
    const onlineMin = now - ONLINE_WINDOW_MS;

    const onlineR = await pool.query(
      `SELECT sv.nick, sv.xp, sv.is_guest, sv.last_seen_at, u.avatar
       FROM site_visitors sv
       LEFT JOIN users u ON u.id = sv.user_id
       WHERE sv.last_seen_at >= $1
       ORDER BY sv.last_seen_at DESC
       LIMIT 50`,
      [onlineMin]
    );

    const lastSeenR = await pool.query(
      `SELECT sv.nick, sv.xp, sv.is_guest, sv.last_seen_at, u.avatar
       FROM site_visitors sv
       LEFT JOIN users u ON u.id = sv.user_id
       WHERE sv.last_seen_at < $1
       ORDER BY sv.last_seen_at DESC
       LIMIT 10`,
      [onlineMin]
    );

    res.json({
      ok: true,
      onlineCount: onlineR.rowCount,
      online: onlineR.rows.map(r => {
        const xp = Number(r.xp || 0);
        const level = xpToLevel(xp);
        return {
          nick: r.nick,
          xp,
          level,
          avatar: normalizeAvatarFilename(r.avatar, level),
          is_guest: !!r.is_guest,
          last_seen_at: Number(r.last_seen_at || 0),
        };
      }),
      lastSeen: lastSeenR.rows.map(r => {
        const xp = Number(r.xp || 0);
        const level = xpToLevel(xp);
        return {
          nick: r.nick,
          xp,
          level,
          avatar: normalizeAvatarFilename(r.avatar, level),
          is_guest: !!r.is_guest,
          last_seen_at: Number(r.last_seen_at || 0),
        };
      }),
    });
  } catch (e) {
    console.error("VISITORS_GET_FAIL:", e);
    res.status(500).json({ ok: false, error: "VISITORS_GET_FAIL" });
  }
});


/* =========================
   GLOBAL CHAT
========================= */

app.get('/api/global-chat/messages', async (req, res) => {
  try {
    // Pega as 100 mensagens MAIS RECENTES. Antes pegava as 100 mais antigas,
    // então mensagens novas eram salvas mas não apareciam no Chat ToolFlix.
    const r = await pool.query(`
      SELECT gc.id, gc.sender_key, gc.nick, gc.xp, gc.level, gc.is_guest, gc.message, gc.big_emoji, gc.created_at, u.frame AS live_frame, u.avatar,
             u.name_color, u.badge, u.title
      FROM global_chat gc
      LEFT JOIN users u ON u.id = gc.user_id
      ORDER BY gc.created_at DESC
      LIMIT 100
    `);

    const rows = r.rows.slice().reverse();

    res.json({
      ok: true,
      messages: rows.map(m => {
        const level = Number(m.level || 1);
        return {
          id: m.id,
          nick: m.nick,
          xp: Number(m.xp || 0),
          level,
          avatar: normalizeAvatarFilename(m.avatar, level),
          frame: m.is_guest ? 'none' : normalizeFrame(m.live_frame),
          ...cosmeticView(m),
          is_guest: !!m.is_guest,
          system: String(m.sender_key || '').startsWith('system:'),
          message: m.message,
          big_emoji: m.big_emoji || "",
          created_at: Number(m.created_at || 0)
        };
      })
    });
  } catch (e) {
    console.error('GLOBAL_CHAT_MESSAGES_FAIL:', e);
    res.status(500).json({ ok: false, error: 'GLOBAL_CHAT_MESSAGES_FAIL' });
  }
});

app.post('/api/global-chat/send', authOptional, async (req, res) => {
  try {
    const text = (req.body?.message || '').toString().trim();
    if (text.length > GLOBAL_CHAT_MAX_LEN) {
      return res.status(400).json({ ok: false, error: 'MESSAGE_TOO_LONG', max: GLOBAL_CHAT_MAX_LEN });
    }

    // emoji gigante: precisa estar no catálogo e o usuário logado precisa ter comprado
    const emoteKey = String(req.body?.big_emoji || '').trim().toLowerCase();
    let bigEmoji = '';
    if (emoteKey) {
      const emoji = EMOTE_BY_KEY[emoteKey];
      if (!emoji) return res.status(400).json({ ok: false, error: 'INVALID_EMOTE' });
      if (!req.user?.id) return res.status(403).json({ ok: false, error: 'LOGIN_REQUIRED' });
      if (!(await userOwns(req.user.id, `emote:${emoteKey}`))) {
        return res.status(403).json({ ok: false, error: 'NOT_OWNED' });
      }
      bigEmoji = emoji;
    }
    if (!text && !bigEmoji) return res.status(400).json({ ok: false, error: 'MESSAGE_REQUIRED' });

    const now = Date.now();
    const senderKey = getVisitorKey(req);

    const last = await pool.query(
      `SELECT created_at FROM global_chat WHERE sender_key=$1 ORDER BY created_at DESC LIMIT 1`,
      [senderKey]
    );
    if (last.rowCount > 0) {
      const lastAt = Number(last.rows[0].created_at || 0);
      if (now - lastAt < GLOBAL_CHAT_SPAM_MS) {
        return res.status(429).json({ ok: false, error: 'SPAM', waitMs: GLOBAL_CHAT_SPAM_MS - (now - lastAt) });
      }
    }

    let nick = req.user?.nick || '';
    let userId = req.user?.id || null;
    let xp = 0;
    let level = 1;
    let isGuest = !userId;
    let frame = 'none';

    if (userId) {
      const ur = await pool.query(`SELECT nick, xp, frame FROM users WHERE id=$1 LIMIT 1`, [userId]);
      nick = ur.rows[0]?.nick || nick || 'Usuário';
      xp = Number(ur.rows[0]?.xp || 0);
      level = xpToLevel(xp);
      frame = normalizeFrame(ur.rows[0]?.frame);
    } else {
      const raw = senderKey.replace(/^guest:/, '');
      const suffix = raw.slice(-2).padStart(2, '0').replace(/\s/g, '');
      nick = `Usuário ${suffix}`;
      xp = 0;
      level = 1;
      isGuest = true;
      frame = 'none';
    }

    const msgId = 'gc_' + Math.random().toString(36).slice(2, 10);
    await pool.query(
      `INSERT INTO global_chat(id,sender_key,user_id,nick,xp,level,is_guest,message,big_emoji,created_at,frame)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [msgId, senderKey, userId, nick, xp, level, isGuest, text, bigEmoji || null, now, frame]
    );

    if (userId) bumpDaily(userId, 'chat', 1).catch(() => {});
    res.json({ ok: true });
  } catch (e) {
    console.error('GLOBAL_CHAT_SEND_FAIL:', e);
    res.status(500).json({ ok: false, error: 'GLOBAL_CHAT_SEND_FAIL' });
  }
});


/* =========================
   CHAT SYSTEM
========================= */

const CHAT_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CHAT_SPAM_MS = 3 * 1000;
const GLOBAL_CHAT_SPAM_MS = 1000;
const GLOBAL_CHAT_MAX_LEN = 200;

async function cleanupExpiredChats() {
  const now = Date.now();

  await pool.query(`
    DELETE FROM chat_messages
    WHERE chat_id IN (SELECT id FROM chats WHERE expires_at < $1)
  `, [now]);

  await pool.query(
    `DELETE FROM chats WHERE expires_at < $1`,
    [now]
  );
}

async function getOrCreateActiveChat(userId) {
  const now = Date.now();

  await cleanupExpiredChats();

  const r = await pool.query(
    `SELECT * FROM chats WHERE user_id=$1 AND expires_at >= $2 LIMIT 1`,
    [userId, now]
  );

  if (r.rowCount > 0) return r.rows[0];

  const chatId = "c_" + Math.random().toString(36).slice(2, 10);
  const expiresAt = now + CHAT_TTL_MS;

  await pool.query(
    `INSERT INTO chats(id,user_id,created_at,expires_at,last_activity_at)
     VALUES($1,$2,$3,$4,$5)`,
    [chatId, userId, now, expiresAt, now]
  );

  return { id: chatId, expires_at: expiresAt };
}


/* =========================
   🤖 BOT DE TOKEN (chat privado)
   Usuário digita !token -> recebe 1 token de 150 dias (uma vez por usuário)
========================= */

const BOT_TOKEN_COMMAND = "!token";
const BOT_TOKEN_DAYS = 150;
const BOT_NAME = "🤖 Bot ToolFlix";

function generateBotToken() {
  // crypto.randomBytes = aleatório seguro (Math.random é previsível)
  const part = () => crypto.randomBytes(3).toString("hex").toUpperCase();
  return "TFX-" + part() + "-" + part();
}

function formatDateBR(ms) {
  try {
    return new Date(Number(ms)).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
  } catch (e) {
    return new Date(Number(ms)).toISOString().slice(0, 10);
  }
}

async function botSendMessage(chatId, text, afterTime) {
  const msgId = "m_" + Math.random().toString(36).slice(2, 10);
  // garante que a resposta do bot fique depois da mensagem do usuário
  const createdAt = Math.max(Date.now(), Number(afterTime || 0) + 1);

  await pool.query(
    `INSERT INTO chat_messages(id,chat_id,sender,message,created_at)
     VALUES($1,$2,'admin',$3,$4)`,
    [msgId, chatId, text, createdAt]
  );
  await pool.query(`UPDATE chats SET last_activity_at=$1 WHERE id=$2`, [createdAt, chatId]);
}

async function botHandleTokenCommand(userId, chatId, userMsgTime) {
  const now = Date.now();
  const expiresAt = now + BOT_TOKEN_DAYS * 24 * 60 * 60 * 1000;

  // 1) Se já é Premium ativo, não gasta o token (evita encurtar o premium que ele já tem)
  const ur = await pool.query(
    `SELECT premium, premium_until FROM users WHERE id=$1 LIMIT 1`,
    [userId]
  );
  const u = ur.rows[0];
  if (u && u.premium && (!u.premium_until || Number(u.premium_until) > now)) {
    await botSendMessage(
      chatId,
      `${BOT_NAME}\n\n💎 Você já é Premium! Quando o seu Premium acabar, digite ${BOT_TOKEN_COMMAND} aqui para receber seu token.`,
      userMsgTime
    );
    return true;
  }

  // 2) Tenta reservar o token único deste usuário (atômico: só 1 pedido passa)
  const client = await pool.connect();
  let newToken = null;
  try {
    await client.query("BEGIN");

    const candidate = generateBotToken();
    const claim = await client.query(
      `INSERT INTO token_requests(user_id,token,created_at)
       VALUES($1,$2,$3)
       ON CONFLICT (user_id) DO NOTHING
       RETURNING token`,
      [userId, candidate, now]
    );

    if (claim.rowCount === 1) {
      await client.query(
        `INSERT INTO tokens(token,created_at,expires_at,used_by,used_at)
         VALUES($1,$2,$3,NULL,NULL)`,
        [candidate, now, expiresAt]
      );
      newToken = candidate;
    }

    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    client.release();
  }

  // 3) Primeira vez: entrega o token
  if (newToken) {
    await botSendMessage(
      chatId,
      `${BOT_NAME}\n\n🎁 Seu token Premium chegou!\n\n` +
      `🔑 Token: ${newToken}\n` +
      `⏳ Validade: ${BOT_TOKEN_DAYS} dias (até ${formatDateBR(expiresAt)})\n\n` +
      `Como ativar: clique em 💎 Premium, cole o token e confirme.\n\n` +
      `⚠️ Cada conta recebe apenas 1 token.`,
      userMsgTime
    );
    return true;
  }

  // 4) Já pediu antes: se o token ainda está válido e não foi usado, mostra de novo
  const prev = await pool.query(
    `SELECT tr.token, t.used_by, t.expires_at
       FROM token_requests tr
       LEFT JOIN tokens t ON t.token = tr.token
      WHERE tr.user_id=$1
      LIMIT 1`,
    [userId]
  );
  const p = prev.rows[0];

  if (p && p.expires_at && !p.used_by && Number(p.expires_at) > now) {
    await botSendMessage(
      chatId,
      `${BOT_NAME}\n\n⚠️ Você já pediu seu token e ele ainda não foi usado.\n\n` +
      `🔑 Token: ${p.token}\n` +
      `⏳ Válido até ${formatDateBR(p.expires_at)}\n\n` +
      `Clique em 💎 Premium, cole o token e confirme.`,
      userMsgTime
    );
  } else {
    await botSendMessage(
      chatId,
      `${BOT_NAME}\n\n⚠️ Você já recebeu seu token. Cada conta pode receber apenas 1.`,
      userMsgTime
    );
  }
  return true;
}

/* USER SEND */

app.post("/api/chat/send", auth, async (req, res) => {
  try {
    const text = (req.body?.message || "").toString().trim();
    if (!text) return res.status(400).json({ ok: false, error: "MESSAGE_REQUIRED" });

    const chat = await getOrCreateActiveChat(req.user.id);
    const now = Date.now();

    const last = await pool.query(
      `SELECT created_at FROM chat_messages
       WHERE chat_id=$1 AND sender='user'
       ORDER BY created_at DESC LIMIT 1`,
      [chat.id]
    );

    if (last.rowCount > 0) {
      const lastAt = Number(last.rows[0].created_at || 0);
      if (now - lastAt < CHAT_SPAM_MS) {
        return res.status(429).json({ ok: false, error: "SPAM", waitMs: CHAT_SPAM_MS - (now - lastAt) });
      }
    }

    const msgId = "m_" + Math.random().toString(36).slice(2, 10);

    await pool.query(
      `INSERT INTO chat_messages(id,chat_id,sender,message,created_at)
       VALUES($1,$2,'user',$3,$4)`,
      [msgId, chat.id, text, now]
    );

    await pool.query(`UPDATE chats SET last_activity_at=$1 WHERE id=$2`, [now, chat.id]);

    // 🤖 Bot: se a mensagem for exatamente !token, responde automaticamente
    let botReplied = false;
    if (text.toLowerCase() === BOT_TOKEN_COMMAND) {
      try {
        botReplied = await botHandleTokenCommand(req.user.id, chat.id, now);
      } catch (botErr) {
        console.error("BOT_TOKEN_FAIL:", botErr);
        try {
          await botSendMessage(
            chat.id,
            `${BOT_NAME}\n\n❌ Não consegui gerar seu token agora. Tente novamente em instantes.`,
            now
          );
        } catch (e2) { /* ignora */ }
      }
    }

    return res.json({ ok: true, messageId: msgId, chatId: chat.id, created_at: now, bot: botReplied });
  } catch (e) {
    console.error("CHAT_SEND_FAIL:", e);
    return res.status(500).json({ ok: false, error: "CHAT_SEND_FAIL" });
  }
});

/* USER READ */

app.get("/api/chat/messages", auth, async (req, res) => {
  const chat = await getOrCreateActiveChat(req.user.id);

  const msgs = await pool.query(
    `SELECT sender,message,created_at
     FROM chat_messages
     WHERE chat_id=$1
     ORDER BY created_at ASC`,
    [chat.id]
  );

  res.json({ ok: true, messages: msgs.rows });
});

/* 🔥 SUPER ADMIN VÊ TODOS CHATS (mesma rota admin) */

app.post(
  "/api/global-chat/delete",
  authOptional,
  requireAdminOrMaster,
  async (req, res) => {
    try {
      const messageId = (req.body?.messageId || req.body?.id || "").toString().trim();
      if (!messageId) {
        return res.status(400).json({ ok: false, error: "MESSAGE_ID_REQUIRED" });
      }
      if (req.user?.nick !== MASTER_NICK) {
        return res.status(403).json({ ok: false, error: "MASTER_ONLY" });
      }

      const now = Date.now();
      const upd = await pool.query(
        `UPDATE global_chat
         SET message = 'Mensagem apagada pelo administrador'
         WHERE id=$1
         RETURNING id`,
        [messageId]
      );

      if (!upd.rowCount) {
        return res.status(404).json({ ok: false, error: "MESSAGE_NOT_FOUND" });
      }

      res.json({ ok: true, deleted: true, messageId, deletedAt: now });
    } catch (e) {
      console.error("GLOBAL_CHAT_DELETE_FAIL:", e);
      res.status(500).json({ ok: false, error: "GLOBAL_CHAT_DELETE_FAIL" });
    }
  }
);

app.get(
  "/api/admin/chats",
  authOptional,
  requireAdminOrMaster,
  async (req, res) => {
    await cleanupExpiredChats();

    // inclui a última mensagem de cada chat (prévia + "aguardando resposta" no painel admin)
    const r = await pool.query(`
      SELECT c.id, c.user_id, u.nick, c.created_at, c.expires_at, c.last_activity_at,
             lm.message AS last_message, lm.sender AS last_sender, lm.created_at AS last_message_at
      FROM chats c
      LEFT JOIN users u ON u.id = c.user_id
      LEFT JOIN LATERAL (
        SELECT m.message, m.sender, m.created_at
        FROM chat_messages m
        WHERE m.chat_id = c.id
        ORDER BY m.created_at DESC
        LIMIT 1
      ) lm ON true
      ORDER BY c.last_activity_at DESC, c.created_at DESC
    `);

    res.json({ ok: true, chats: r.rows });
  }
);

app.get(
  "/api/admin/chats/:chatId/messages",
  authOptional,
  requireAdminOrMaster,
  async (req, res) => {
    const msgs = await pool.query(
      `SELECT sender,message,created_at
       FROM chat_messages
       WHERE chat_id=$1
       ORDER BY created_at ASC`,
      [req.params.chatId]
    );

    res.json({ ok: true, messages: msgs.rows });
  }
);

app.post(
  "/api/admin/chats/:chatId/send",
  authOptional,
  requireAdminOrMaster,
  async (req, res) => {
    const text = (req.body?.message || "").toString().trim();
    if (!text) return res.status(400).json({ ok: false });

    const msgId = "m_" + Math.random().toString(36).slice(2, 10);

    await pool.query(
      `INSERT INTO chat_messages(id,chat_id,sender,message,created_at)
       VALUES($1,$2,'admin',$3,$4)`,
      [msgId, req.params.chatId, text, Date.now()]
    );

    // atualiza última atividade do chat
    await pool.query(`UPDATE chats SET last_activity_at=$1 WHERE id=$2`, [Date.now(), req.params.chatId]);

    res.json({ ok: true });
  }
);



app.post(
  "/api/admin/chats/open-by-nick",
  authOptional,
  requireAdminOrMaster,
  async (req, res) => {
    try {
      const nick = (req.body?.nick || "").toString().trim();
      if (!nick) return res.status(400).json({ ok: false, error: "NICK_REQUIRED" });

      // Busca usuário pelo nick
      const u = await pool.query(
        `SELECT id, nick FROM users WHERE LOWER(nick)=LOWER($1) LIMIT 1`,
        [nick]
      );
      if (u.rowCount === 0)
        return res.status(404).json({ ok: false, error: "USER_NOT_FOUND" });

      const user = u.rows[0];

      // Cria ou reutiliza chat ativo
      const chat = await getOrCreateActiveChat(user.id);

      res.json({ ok: true, chat: { id: chat.id, nick: user.nick, user_id: user.id } });
    } catch (e) {
      console.error("open-by-nick error:", e);
      res.status(500).json({ ok: false, error: "OPEN_CHAT_FAIL" });
    }
  }
);

/* ===== ROTAS DE VIEWS / VISITAS / CONTADOR ===== */

// Helper para ler e incrementar visitas
async function getVisitCount(){ 
  const r = await pool.query(`SELECT value FROM site_stats WHERE key='visits'`);
  return Number(r.rows[0]?.value || 0);
}
async function incrementVisitCount(){
  await pool.query(`UPDATE site_stats SET value = value + 1 WHERE key='visits'`);
  return getVisitCount();
}

// POST /api/visit  — alias
app.post("/api/visit", async (req, res) => {
  try { const count = await incrementVisitCount(); res.json({ ok:true, count }); }
  catch(e){ res.status(500).json({ ok:false }); }
});

// POST /api/views/hit  — alias
app.post("/api/views/hit", async (req, res) => {
  try { const views = await incrementVisitCount(); res.json({ ok:true, views }); }
  catch(e){ res.status(500).json({ ok:false }); }
});

// POST /api/views/increment — alias
app.post("/api/views/increment", async (req, res) => {
  try { const views = await incrementVisitCount(); res.json({ ok:true, views }); }
  catch(e){ res.status(500).json({ ok:false }); }
});

// POST /api/stats/views/hit — alias
app.post("/api/stats/views/hit", async (req, res) => {
  try { const views = await incrementVisitCount(); res.json({ ok:true, views }); }
  catch(e){ res.status(500).json({ ok:false }); }
});

// POST /api/visitas/hit — alias
app.post("/api/visitas/hit", async (req, res) => {
  try { const total = await incrementVisitCount(); res.json({ ok:true, total }); }
  catch(e){ res.status(500).json({ ok:false }); }
});

// POST /api/analytics/visit — alias
app.post("/api/analytics/visit", async (req, res) => {
  try { const count = await incrementVisitCount(); res.json({ ok:true, count }); }
  catch(e){ res.status(500).json({ ok:false }); }
});

// GET /api/views — retorna total sem incrementar
app.get("/api/views", async (req, res) => {
  try { const views = await getVisitCount(); res.json({ ok:true, views }); }
  catch(e){ res.status(500).json({ ok:false }); }
});

// GET /api/stats/views — alias
app.get("/api/stats/views", async (req, res) => {
  try { const views = await getVisitCount(); res.json({ ok:true, views }); }
  catch(e){ res.status(500).json({ ok:false }); }
});

// GET /api/visitas — alias
app.get("/api/visitas", async (req, res) => {
  try { const total = await getVisitCount(); res.json({ ok:true, total }); }
  catch(e){ res.status(500).json({ ok:false }); }
});

