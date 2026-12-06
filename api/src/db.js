require("dotenv").config();
const { Pool } = require("pg");

/**
 * PostgreSQL connection pool.
 * Reads configuration from environment variables (see .env).
 * Using a pool allows multiple concurrent requests to reuse connections efficiently.
 */
const pool = new Pool({
    host:     process.env.DB_HOST     || "localhost",
    port:     Number(process.env.DB_PORT) || 5432,
    database: process.env.DB_NAME     || "softplan",
    user:     process.env.DB_USER     || "softplan_user",
    password: process.env.DB_PASSWORD || "softplan_password",
});

module.exports = pool;
