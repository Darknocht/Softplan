const express = require("express");
const pool = require("../db");
const authenticateToken = require("../middleware/auth");

const router = express.Router();

/**
 * Escape SQL LIKE/ILIKE wildcard characters so user input is matched literally.
 * @param {string} value
 * @returns {string}
 */
function escapeLikePattern(value) {
    return value.replace(/[\\%_]/g, "\\$&");
}

// ---------------------------------------------------------------------------
// GET /users/search?q=<query> — Search users by username or email
// ---------------------------------------------------------------------------
router.get("/search", authenticateToken, async (req, res) => {
    const rawQuery = req.query.q;

    if (typeof rawQuery !== "string") {
        return res.status(400).json({ error: "Search query 'q' is required" });
    }

    const query = rawQuery.trim();
    if (query.length < 1 || query.length > 100) {
        return res.status(400).json({ error: "Search query 'q' must be between 1 and 100 characters" });
    }

    try {
        const pattern = `%${escapeLikePattern(query)}%`;

        // Exclude the authenticated user so they search for other collaborators
        const { rows } = await pool.query(
            `SELECT id, username, email
             FROM users
             WHERE id <> $1
               AND (username ILIKE $2 ESCAPE '\\' OR email ILIKE $2 ESCAPE '\\')
             ORDER BY username ASC
             LIMIT 20`,
            [req.user.id, pattern]
        );

        return res.status(200).json(rows);
    } catch (err) {
        console.error("GET /users/search error:", err);
        return res.status(500).json({ error: "Internal server error" });
    }
});

module.exports = router;
