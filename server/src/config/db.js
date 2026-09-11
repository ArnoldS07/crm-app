require('dotenv').config();

// Use SQLite in production (Render), MySQL locally
const useLocalMySQL = process.env.NODE_ENV !== 'production' && process.env.DB_TYPE !== 'sqlite';

let pool;

if (useLocalMySQL) {
  const mysql = require('mysql2/promise');
  pool = mysql.createPool({
    host: process.env.DB_HOST || 'localhost',
    port: process.env.DB_PORT || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'permit_declaration',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    decimalNumbers: true,
    dateStrings: true,
  });
} else {
  // SQLite for production/Render
  const Database = require('better-sqlite3');
  const fs = require('fs');
  const path = require('path');

  const dbPath = process.env.DB_PATH || '/tmp/permit_declaration.db';
  const dbDir = path.dirname(dbPath);

  // Create directory if it doesn't exist
  if (!fs.existsSync(dbDir)) {
    fs.mkdirSync(dbDir, { recursive: true });
  }

  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');

  // Wrapper to make SQLite look like mysql2/promise pool
  pool = {
    async query(sql, params) {
      try {
        // Convert MySQL syntax to SQLite where needed
        let sqliteSql = sql.replace(/`/g, '"');

        if (sqliteSql.includes('LIMIT ? OFFSET ?')) {
          // Handle pagination
          const stmt = db.prepare(sqliteSql);
          const rows = stmt.all(...params);
          return [rows, []];
        }

        const stmt = db.prepare(sqliteSql);
        const result = stmt.run(...params);

        if (sql.trim().toUpperCase().startsWith('SELECT')) {
          const rows = stmt.all(...params);
          return [rows, []];
        }

        return [{ affectedRows: result.changes, insertId: result.lastInsertRowid }, []];
      } catch (err) {
        throw err;
      }
    },
    async getConnection() {
      return pool; // Return self as connection
    },
  };
}

module.exports = pool;
