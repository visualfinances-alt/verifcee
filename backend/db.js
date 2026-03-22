// backend/db.js
const sqlite3 = require("sqlite3").verbose();
const path = require("path");

const db = new sqlite3.Database(path.join(__dirname, "../verifcee.db"));

db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY, email TEXT UNIQUE NOT NULL,
    plan TEXT NOT NULL DEFAULT 'free',
    stripe_customer_id TEXT, stripe_subscription_id TEXT,
    analyses_used INTEGER NOT NULL DEFAULT 0,
    analyses_limit INTEGER NOT NULL DEFAULT 3,
    quota_reset_at TEXT NOT NULL DEFAULT (date('now', '+1 month')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS magic_links (
    token TEXT PRIMARY KEY, user_id TEXT NOT NULL,
    expires_at TEXT NOT NULL, used INTEGER NOT NULL DEFAULT 0
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at TEXT NOT NULL
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS analyses (
    id TEXT PRIMARY KEY, user_id TEXT NOT NULL, filename TEXT NOT NULL,
    score INTEGER NOT NULL, result_json TEXT NOT NULL, type_cee TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`);
});

function dbGet(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => err ? reject(err) : resolve(row));
  });
}
function dbAll(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => err ? reject(err) : resolve(rows));
  });
}
function dbRun(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function(err) { err ? reject(err) : resolve(this); });
  });
}

const Users = {
  findByEmail: (email) => dbGet("SELECT * FROM users WHERE email = ?", [email]),
  findById:    (id)    => dbGet("SELECT * FROM users WHERE id = ?", [id]),
  create: (id, email)  => dbRun(
    "INSERT INTO users (id, email) VALUES (?, ?)", [id, email]
  ),
  incrementUsage: (id) => dbRun(
    "UPDATE users SET analyses_used = analyses_used + 1 WHERE id = ?", [id]
  ),
  resetQuotaIfNeeded: async (user) => {
    if (new Date(user.quota_reset_at) <= new Date()) {
      await dbRun(
        "UPDATE users SET analyses_used = 0, quota_reset_at = date('now', '+1 month') WHERE id = ?",
        [user.id]
      );
      return { ...user, analyses_used: 0 };
    }
    return user;
  },
  updatePlan: (userId, plan, stripeCustomerId, stripeSubscriptionId) => {
    const limits = { free:3, basic:20, pro:100, enterprise:999999 };
    return dbRun(
      "UPDATE users SET plan=?, stripe_customer_id=?, stripe_subscription_id=?, analyses_limit=?, quota_reset_at=date('now','+1 month') WHERE id=?",
      [plan, stripeCustomerId, stripeSubscriptionId, limits[plan]||3, userId]
    );
  },
  downgradeToFree: (stripeSubscriptionId) => dbRun(
    "UPDATE users SET plan='free', analyses_limit=3, stripe_subscription_id=NULL WHERE stripe_subscription_id=?",
    [stripeSubscriptionId]
  ),
};

const MagicLinks = {
  create: (token, userId) => dbRun(
    "INSERT INTO magic_links (token, user_id, expires_at) VALUES (?, ?, datetime('now', '+10 minutes'))",
    [token, userId]
  ),
  find: (token) => dbGet(
    "SELECT * FROM magic_links WHERE token = ? AND used = 0", [token]
  ),
  markUsed: (token) => dbRun("UPDATE magic_links SET used=1 WHERE token=?", [token]),
  cleanup:  ()      => dbRun("DELETE FROM magic_links WHERE expires_at < datetime('now')"),
};

const Sessions = {
  create: (token, userId) => dbRun(
    "INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, datetime('now', '+30 days'))",
    [token, userId]
  ),
  find: (token) => dbGet(
    `SELECT s.token, s.expires_at, u.id, u.email, u.plan,
            u.analyses_used, u.analyses_limit, u.quota_reset_at,
            u.stripe_customer_id, u.stripe_subscription_id
     FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token = ? AND s.expires_at > datetime('now')`,
    [token]
  ),
  delete: (token) => dbRun("DELETE FROM sessions WHERE token=?", [token]),
};

const Analyses = {
  create: (id, userId, filename, score, result, typeCee) => dbRun(
    "INSERT INTO analyses (id, user_id, filename, score, result_json, type_cee) VALUES (?,?,?,?,?,?)",
    [id, userId, filename, score, JSON.stringify(result), typeCee]
  ),
  findByUser: (userId) => dbAll(
    `SELECT id, filename, score, type_cee, created_at,
            json_extract(result_json, '$.risque_rejet') as risque_rejet
     FROM analyses WHERE user_id = ? ORDER BY created_at DESC`,
    [userId]
  ),
  findById: async (id, userId) => {
    const row = await dbGet(
      "SELECT * FROM analyses WHERE id = ? AND user_id = ?", [id, userId]
    );
    if (!row) return null;
    return { ...row, result: JSON.parse(row.result_json) };
  },
};

module.exports = { db, Users, MagicLinks, Sessions, Analyses };