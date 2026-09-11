const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');

async function initDatabase() {
  try {
    const dbPath = process.env.DB_PATH || '/tmp/permit_declaration.db';
    const dbDir = path.dirname(dbPath);

    // Create directory if needed
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
    }

    const db = new Database(dbPath);
    db.pragma('journal_mode = WAL');

    // Check if tables exist
    const tables = db.prepare(`
      SELECT name FROM sqlite_master
      WHERE type='table' AND name='users'
    `).all();

    if (tables.length === 0) {
      console.log('[db] Initializing SQLite database...');

      // Read and execute schema
      const schemaPath = path.join(__dirname, '../../schema.sql');
      if (!fs.existsSync(schemaPath)) {
        console.error('[db] schema.sql not found at', schemaPath);
        return;
      }

      const schemaSql = fs.readFileSync(schemaPath, 'utf8');

      // Convert MySQL to SQLite syntax
      let sqliteSql = schemaSql
        .replace(/AUTO_INCREMENT/g, 'AUTOINCREMENT')
        .replace(/CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci/g, '')
        .replace(/ENGINE=InnoDB/g, '')
        .replace(/DEFAULT CURRENT_TIMESTAMP/g, 'DEFAULT CURRENT_TIMESTAMP')
        .replace(/ON UPDATE CURRENT_TIMESTAMP/g, '')
        .replace(/DATETIME/g, 'TEXT')
        .replace(/DATE/g, 'TEXT');

      // Split and execute statements
      const statements = sqliteSql.split(';').filter(s => s.trim());
      statements.forEach((statement, index) => {
        try {
          db.exec(statement);
        } catch (err) {
          // Skip errors for now
          console.log(`[db] Skipped statement ${index + 1}: ${err.message.slice(0, 50)}`);
        }
      });

      console.log('[db] SQLite database initialized ✓');
    } else {
      console.log('[db] SQLite database already initialized');
    }

    db.close();
  } catch (err) {
    console.error('[db] Initialization error:', err.message);
  }
}

module.exports = { initDatabase };
