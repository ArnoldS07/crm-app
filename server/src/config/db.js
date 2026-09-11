const mysql = require('mysql2/promise');
require('dotenv').config();

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'localhost',
  port: process.env.DB_PORT || 3306,
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'permit_declaration',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  decimalNumbers: true,
  // DATE/DATETIME columns come back as plain strings ("2024-03-01") instead of
  // JS Date objects, so no local-timezone shift happens when they're serialized to JSON.
  dateStrings: true,
});

module.exports = pool;
