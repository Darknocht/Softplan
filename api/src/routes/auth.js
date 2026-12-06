const express = require("express");
const bcrypt = require("bcryptjs");
const pool = require("../db");
const { signAccessToken } = require("../utils/jwt");
const authenticateToken = require("../middleware/auth");

const router = express.Router();

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BCRYPT_SALT_ROUNDS = 12;

/**
 * Normalize and validate an email address.
 * @param {unknown} rawEmail
 * @returns {string|null} Normalized email or null if invalid
 */
function normalizeValidEmail(rawEmail) {
    if (typeof rawEmail !== "string") {
        return null;
    }
    const email = rawEmail.trim().toLowerCase();
    if (!email || email.length > 255 || !EMAIL_REGEX.test(email)) {
        return null;
    }
    return email;
}

// ---------------------------------------------------------------------------
// POST /auth/register — Create a new user account with a hashed password
// ---------------------------------------------------------------------------
router.post("/register", async (req, res) => {
    const { email: rawEmail, password } = req.body || {};

    const email = normalizeValidEmail(rawEmail);
    if (!email) {
        return res.status(400).json({ error: "Invalid email" });
    }

    if (typeof password !== "string" || password.length < 8 || password.length > 128) {
        return res.status(400).json({ error: "Password must be between 8 and 128 characters" });
    }

    try {
        // Check if an account already exists with this email
        const existing = await pool.query(
            "SELECT id FROM users WHERE email = $1",
            [email]
        );
        if (existing.rows.length > 0) {
            return res.status(409).json({ error: "Email already in use" });
        }

        // Hash the password before storing it in PostgreSQL
        const passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);

        const { rows } = await pool.query(
            `INSERT INTO users (email, password_hash)
             VALUES ($1, $2)
             RETURNING id, email, created_at`,
            [email, passwordHash]
        );

        const user = rows[0];
        const token = signAccessToken(user);

        return res.status(201).json({ token, user });
    } catch (err) {
        // Handle race condition on the unique email constraint
        if (err.code === "23505") {
            return res.status(409).json({ error: "Email already in use" });
        }
        console.error("POST /auth/register error:", err);
        return res.status(500).json({ error: "Internal server error" });
    }
});

// ---------------------------------------------------------------------------
// POST /auth/login — Authenticate user with email and password
// ---------------------------------------------------------------------------
router.post("/login", async (req, res) => {
    const { email: rawEmail, password } = req.body || {};

    if (typeof rawEmail !== "string" || typeof password !== "string" || !rawEmail.trim() || !password) {
        return res.status(400).json({ error: "Email and password are required" });
    }

    const email = rawEmail.trim().toLowerCase();

    try {
        const { rows } = await pool.query(
            "SELECT id, email, password_hash, created_at FROM users WHERE email = $1",
            [email]
        );

        if (rows.length === 0) {
            return res.status(401).json({ error: "Invalid email or password" });
        }

        const userRecord = rows[0];
        const passwordMatches = await bcrypt.compare(password, userRecord.password_hash);

        if (!passwordMatches) {
            return res.status(401).json({ error: "Invalid email or password" });
        }

        const user = {
            id: userRecord.id,
            email: userRecord.email,
            created_at: userRecord.created_at,
        };
        const token = signAccessToken(user);

        return res.status(200).json({ token, user });
    } catch (err) {
        console.error("POST /auth/login error:", err);
        return res.status(500).json({ error: "Internal server error" });
    }
});

// ---------------------------------------------------------------------------
// GET /auth/me — Return the currently authenticated user profile
// ---------------------------------------------------------------------------
router.get("/me", authenticateToken, async (req, res) => {
    try {
        const { rows } = await pool.query(
            "SELECT id, email, created_at FROM users WHERE id = $1",
            [req.user.id]
        );

        if (rows.length === 0) {
            return res.status(404).json({ error: "User not found" });
        }

        return res.status(200).json(rows[0]);
    } catch (err) {
        console.error("GET /auth/me error:", err);
        return res.status(500).json({ error: "Internal server error" });
    }
});

module.exports = router;
