const sqlite3 = require("sqlite3").verbose();
const db = new sqlite3.Database("./streak.db");

function ensureColumn(table, column, typeSql) {
  db.all(`PRAGMA table_info(${table})`, [], (err, rows) => {
    if (err) return;
    const exists = rows.some(r => r.name === column);
    if (!exists) db.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${typeSql}`);
  });
}

db.serialize(() => {
  db.run(`
    CREATE TABLE IF NOT EXISTS pairs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      user1 TEXT NOT NULL,
      user2 TEXT NOT NULL,
      current_streak INTEGER DEFAULT 0,
      best_streak INTEGER DEFAULT 0,
      last_increment_day TEXT,
      activity_day TEXT,
      user1_done INTEGER DEFAULT 0,
      user2_done INTEGER DEFAULT 0
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS settings (
      guild_id TEXT PRIMARY KEY,
      streak_channel_id TEXT,
      timezone TEXT DEFAULT 'Asia/Jakarta',
      warn_hour INTEGER DEFAULT 22,
      warn_minute INTEGER DEFAULT 0
    )
  `);

  ensureColumn("pairs", "last_increment_day", "TEXT");
  ensureColumn("pairs", "activity_day", "TEXT");
  ensureColumn("settings", "timezone", "TEXT DEFAULT 'Asia/Jakarta'");
  ensureColumn("settings", "warn_hour", "INTEGER DEFAULT 22");
  ensureColumn("settings", "warn_minute", "INTEGER DEFAULT 0");
});

module.exports = db;
