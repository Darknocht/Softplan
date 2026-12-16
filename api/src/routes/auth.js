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

/**
 * Normalize and validate a username.
 * Disallows '@' so usernames cannot be confused with email addresses.
 * @param {unknown} rawUsername
 * @returns {string|null} Trimmed username or null if invalid
 */
function normalizeValidUsername(rawUsername) {
    if (typeof rawUsername !== "string") {
        return null;
    }
    const username = rawUsername.trim();
    if (username.length < 2 || username.length > 50 || username.includes("@")) {
        return null;
    }
    return username;
}

/**
 * Validate password complexity requirements.
 * @param {unknown} password
 * @returns {boolean}
 */
function isValidPassword(password) {
    return (
        typeof password === "string" &&
        password.length >= 8 &&
        Buffer.byteLength(password, "utf8") <= 72 &&
        /[A-Z]/.test(password) &&
        /[a-z]/.test(password) &&
        /[0-9]/.test(password) &&
        /[\p{P}\p{S}]/u.test(password)
    );
}

// ---------------------------------------------------------------------------
// POST /auth/register — Create a new user account with a hashed password
// ---------------------------------------------------------------------------
router.post("/register", async (req, res) => {
    const { username: rawUsername, email: rawEmail, password } = req.body || {};

    const username = normalizeValidUsername(rawUsername);
    if (!username) {
        return res.status(400).json({
            error: "Username must be between 2 and 50 characters and cannot contain '@'",
        });
    }

    const email = normalizeValidEmail(rawEmail);
    if (!email) {
        return res.status(400).json({ error: "Invalid email" });
    }

    // Validate password requirements
    if (!isValidPassword(password)) {
        return res.status(400).json({
            error: "Password must contain at least 8 characters, an uppercase letter, a lowercase letter, a number and a special character, and must not exceed 72 bytes.",
        });
    }

    try {
        // Check if an account already exists with this email or username
        const existingEmail = await pool.query(
            "SELECT id FROM users WHERE email = $1",
            [email]
        );
        if (existingEmail.rows.length > 0) {
            return res.status(409).json({ error: "Email already in use" });
        }

        const existingUsername = await pool.query(
            "SELECT id FROM users WHERE LOWER(username) = LOWER($1)",
            [username]
        );
        if (existingUsername.rows.length > 0) {
            return res.status(409).json({ error: "Username already in use" });
        }

        // Hash the password before storing it in PostgreSQL
        const passwordHash = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);

        const { rows } = await pool.query(
            `INSERT INTO users (username, email, password_hash)
             VALUES ($1, $2, $3)
                 RETURNING id, username, email, created_at`,
            [username, email, passwordHash]
        );

        const user = rows[0];
        const token = signAccessToken(user);

        return res.status(201).json({ token, user });
    } catch (err) {
        // Handle race conditions on unique constraints
        if (err.code === "23505") {
            const conflictField =
                err.constraint && err.constraint.includes("username") ? "Username" : "Email";
            return res.status(409).json({ error: `${conflictField} already in use` });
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
            "SELECT id, username, email, password_hash, created_at FROM users WHERE email = $1",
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
            username: userRecord.username,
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
            "SELECT id, username, email, created_at FROM users WHERE id = $1",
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

// ---------------------------------------------------------------------------
// PATCH /auth/me — Update authenticated user's profile (username, email, password)
// ---------------------------------------------------------------------------
router.patch("/me", authenticateToken, async (req, res) => {
    const {
        username: rawUsername,
        email: rawEmail,
        newPassword,
        currentPassword,
    } = req.body || {};

    const updates = [];
    const values = [];

    // 1. Validate inputs before hitting the database
    let normalizedUsername;
    if (rawUsername !== undefined) {
        normalizedUsername = normalizeValidUsername(rawUsername);
        if (!normalizedUsername) {
            return res.status(400).json({
                error: "Username must be between 2 and 50 characters and cannot contain '@'",
            });
        }
    }

    let normalizedEmail;
    if (rawEmail !== undefined) {
        normalizedEmail = normalizeValidEmail(rawEmail);
        if (!normalizedEmail) {
            return res.status(400).json({ error: "Invalid email" });
        }
    }

    if (newPassword !== undefined && !isValidPassword(newPassword)) {
        return res.status(400).json({
            error: "Password must contain at least 8 characters, an uppercase letter, a lowercase letter, a number and a special character, and must not exceed 72 bytes.",
        });
    }

    if (
        normalizedUsername === undefined &&
        normalizedEmail === undefined &&
        newPassword === undefined
    ) {
        return res.status(400).json({ error: "No valid fields to update" });
    }

    // Require current password for sensitive changes (email or password)
    const isSensitiveChange = normalizedEmail !== undefined || newPassword !== undefined;
    if (isSensitiveChange && (typeof currentPassword !== "string" || !currentPassword)) {
        return res.status(400).json({
            error: "Current password is required to change email or password",
        });
    }

    try {
        // 2. Fetch current user record
        const userResult = await pool.query(
            "SELECT id, username, email, password_hash FROM users WHERE id = $1",
            [req.user.id]
        );

        if (userResult.rows.length === 0) {
            return res.status(404).json({ error: "User not found" });
        }

        const currentUser = userResult.rows[0];

        // 3. Verify current password if needed
        if (isSensitiveChange) {
            const passwordMatches = await bcrypt.compare(
                currentPassword,
                currentUser.password_hash
            );
            if (!passwordMatches) {
                return res.status(401).json({ error: "Current password is incorrect" });
            }
        }

        // 4. Check uniqueness & prepare SQL updates
        if (normalizedUsername !== undefined && normalizedUsername !== currentUser.username) {
            const existingUsername = await pool.query(
                "SELECT id FROM users WHERE LOWER(username) = LOWER($1) AND id <> $2",
                [normalizedUsername, req.user.id]
            );
            if (existingUsername.rows.length > 0) {
                return res.status(409).json({ error: "Username already in use" });
            }
            values.push(normalizedUsername);
            updates.push(`username = $${values.length}`);
        }

        if (normalizedEmail !== undefined && normalizedEmail !== currentUser.email) {
            const existingEmail = await pool.query(
                "SELECT id FROM users WHERE email = $1 AND id <> $2",
                [normalizedEmail, req.user.id]
            );
            if (existingEmail.rows.length > 0) {
                return res.status(409).json({ error: "Email already in use" });
            }
            values.push(normalizedEmail);
            updates.push(`email = $${values.length}`);
        }

        if (newPassword !== undefined) {
            const passwordHash = await bcrypt.hash(newPassword, BCRYPT_SALT_ROUNDS);
            values.push(passwordHash);
            updates.push(`password_hash = $${values.length}`);
        }

        // If submitted values are identical to existing ones, return current profile
        if (updates.length === 0) {
            const { rows } = await pool.query(
                "SELECT id, username, email, created_at FROM users WHERE id = $1",
                [req.user.id]
            );
            return res.status(200).json({ user: rows[0] });
        }

        // 5. Execute update and return a refreshed JWT
        values.push(req.user.id);
        const { rows } = await pool.query(
            `UPDATE users
             SET ${updates.join(", ")}
             WHERE id = $${values.length}
             RETURNING id, username, email, created_at`,
            values
        );

        const updatedUser = rows[0];
        const token = signAccessToken(updatedUser);

        return res.status(200).json({ token, user: updatedUser });
    } catch (err) {
        if (err.code === "23505") {
            const conflictField =
                err.constraint && err.constraint.includes("username") ? "Username" : "Email";
            return res.status(409).json({ error: `${conflictField} already in use` });
        }
        console.error("PATCH /auth/me error:", err);
        return res.status(500).json({ error: "Internal server error" });
    }
});

// ---------------------------------------------------------------------------
// DELETE /auth/me — Permanently delete the authenticated user's account
// ---------------------------------------------------------------------------
router.delete("/me", authenticateToken, async (req, res) => {
    const { password } = req.body || {};

    if (typeof password !== "string" || !password) {
        return res.status(400).json({ error: "Password confirmation is required" });
    }

    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const userResult = await client.query(
            "SELECT id, password_hash FROM users WHERE id = $1",
            [req.user.id]
        );

        if (userResult.rows.length === 0) {
            await client.query("ROLLBACK");
            return res.status(404).json({ error: "User not found" });
        }

        const passwordMatches = await bcrypt.compare(
            password,
            userResult.rows[0].password_hash
        );

        if (!passwordMatches) {
            await client.query("ROLLBACK");
            return res.status(401).json({ error: "Invalid password" });
        }

        // Clean up related records safely (even if ON DELETE CASCADE is not set in DB)
        await client.query("DELETE FROM task_shares WHERE user_id = $1", [req.user.id]);
        await client.query(
            "DELETE FROM task_shares WHERE task_id IN (SELECT id FROM tasks WHERE user_id = $1)",
            [req.user.id]
        );
        await client.query("DELETE FROM tasks WHERE user_id = $1", [req.user.id]);
        await client.query("DELETE FROM users WHERE id = $1", [req.user.id]);

        await client.query("COMMIT");
        return res.status(204).send();
    } catch (err) {
        await client.query("ROLLBACK");
        console.error("DELETE /auth/me error:", err);
        return res.status(500).json({ error: "Internal server error" });
    } finally {
        client.release();
    }
});

module.exports = router;
