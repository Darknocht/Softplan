const express = require("express");
const pool = require("../db");
const authenticateToken = require("../middleware/auth");
const { sanitizePlainText } = require("../utils/sanitize");

const router = express.Router();

const VALID_STATUSES = ["todo", "in-progress", "done"];
const VALID_SHARE_ROLES = ["admin", "editor", "subscriber"];
const DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_REGEX = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

// Protect all task and sharing routes
router.use(authenticateToken);

/**
 * Parse a positive integer ID from a route parameter or body field.
 * @param {unknown} rawId
 * @returns {number|null}
 */
function parsePositiveIntId(rawId) {
    if (rawId === undefined || rawId === null || rawId === "") {
        return null;
    }
    const id = Number(rawId);
    if (!Number.isInteger(id) || id <= 0) {
        return null;
    }
    return id;
}

/**
 * Validate and sanitize a task title.
 * @param {unknown} rawTitle
 * @returns {{ valid: true, value: string } | { valid: false, error: string }}
 */
function validateTitle(rawTitle) {
    if (typeof rawTitle !== "string") {
        return { valid: false, error: "Invalid title" };
    }
    const sanitized = sanitizePlainText(rawTitle).trim();
    if (sanitized.length === 0 || sanitized.length > 100) {
        return { valid: false, error: "Invalid title" };
    }
    return { valid: true, value: sanitized };
}

/**
 * Validate and sanitize a task description.
 * @param {unknown} rawDescription
 * @returns {{ valid: true, value: string } | { valid: false, error: string }}
 */
function validateDescription(rawDescription) {
    if (typeof rawDescription !== "string" || rawDescription.length > 500) {
        return { valid: false, error: "Invalid description" };
    }
    const sanitized = sanitizePlainText(rawDescription);
    if (/script/i.test(sanitized)) {
        return { valid: false, error: "Invalid description" };
    }
    return { valid: true, value: sanitized };
}

/**
 * Validate an ISO calendar date string (YYYY-MM-DD) and ensure it exists on the calendar.
 * @param {unknown} rawDate
 * @returns {{ valid: true, value: string|null } | { valid: false, error: string }}
 */
function validateDate(rawDate) {
    if (rawDate === null || rawDate === undefined) {
        return { valid: true, value: null };
    }
    if (typeof rawDate !== "string") {
        return { valid: false, error: "Invalid date format" };
    }
    const match = DATE_REGEX.exec(rawDate);
    if (!match) {
        return { valid: false, error: "Invalid date format" };
    }
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const parsed = new Date(Date.UTC(year, month - 1, day));
    if (
        parsed.getUTCFullYear() !== year ||
        parsed.getUTCMonth() !== month - 1 ||
        parsed.getUTCDate() !== day
    ) {
        return { valid: false, error: "Invalid date format" };
    }
    return { valid: true, value: rawDate };
}

/**
 * Validate a 24-hour time string (HH:MM or HH:MM:SS).
 * @param {unknown} rawTime
 * @returns {{ valid: true, value: string|null } | { valid: false, error: string }}
 */
function validateTime(rawTime) {
    if (rawTime === null || rawTime === undefined) {
        return { valid: true, value: null };
    }
    if (typeof rawTime !== "string" || !TIME_REGEX.test(rawTime)) {
        return { valid: false, error: "Invalid time format" };
    }
    return { valid: true, value: rawTime };
}

/**
 * Sanitize task text fields before returning them to the client.
 * @param {object} task
 * @returns {object}
 */
function formatTask(task) {
    return {
        ...task,
        title: sanitizePlainText(task.title ?? ""),
        description: sanitizePlainText(task.description ?? ""),
    };
}

/**
 * Fetch a task if the user is either its creator or a collaborator,
 * along with the user's effective role ('admin', 'editor', or 'subscriber').
 * @param {number} taskId
 * @param {number|string} userId
 * @returns {Promise<object|null>}
 */
async function getTaskWithRole(taskId, userId) {
    const { rows } = await pool.query(
        `SELECT
             t.*,
             CASE
                 WHEN t.user_id = $2 THEN 'admin'
                 ELSE ts.role
             END AS role
         FROM tasks t
         LEFT JOIN task_shares ts
             ON ts.task_id = t.id AND ts.user_id = $2
         WHERE t.id = $1
           AND (t.user_id = $2 OR ts.user_id = $2)`,
        [taskId, userId]
    );
    return rows[0] || null;
}

/**
 * Validate :id, verify task access, and enforce allowed roles.
 * Sends the appropriate HTTP error response and returns null on failure.
 * @param {import("express").Request} req
 * @param {import("express").Response} res
 * @param {string[]} allowedRoles
 * @returns {Promise<object|null>}
 */
async function requireTaskAccess(req, res, allowedRoles) {
    const taskId = parsePositiveIntId(req.params.id);
    if (!taskId) {
        res.status(400).json({ error: "Invalid task id" });
        return null;
    }

    const task = await getTaskWithRole(taskId, req.user.id);
    if (!task) {
        res.status(404).json({ error: "Task not found" });
        return null;
    }

    if (!allowedRoles.includes(task.role)) {
        res.status(403).json({ error: "Insufficient permissions" });
        return null;
    }

    return task;
}

/**
 * Look up a target user for sharing by userId, identifier (username or email), email, or username.
 * @param {object} body
 * @returns {Promise<{ id: string|number, username: string, email: string } | null>}
 */
async function findTargetUser({ userId, identifier, email, username }) {
    const parsedUserId = parsePositiveIntId(userId);
    if (parsedUserId) {
        const { rows } = await pool.query(
            "SELECT id, username, email FROM users WHERE id = $1",
            [parsedUserId]
        );
        return rows[0] || null;
    }

    if (typeof identifier === "string" && identifier.trim()) {
        const value = identifier.trim();
        const { rows } = await pool.query(
            `SELECT id, username, email
             FROM users
             WHERE email = LOWER($1) OR LOWER(username) = LOWER($1)`,
            [value]
        );
        return rows[0] || null;
    }

    if (typeof email === "string" && email.trim()) {
        const { rows } = await pool.query(
            "SELECT id, username, email FROM users WHERE email = LOWER($1)",
            [email.trim()]
        );
        return rows[0] || null;
    }

    if (typeof username === "string" && username.trim()) {
        const { rows } = await pool.query(
            "SELECT id, username, email FROM users WHERE LOWER(username) = LOWER($1)",
            [username.trim()]
        );
        return rows[0] || null;
    }

    return null;
}

// ---------------------------------------------------------------------------
// GET /tasks — Return all tasks created by or shared with the user
// ---------------------------------------------------------------------------
router.get("/", async (req, res) => {
    try {
        const { rows } = await pool.query(
            `SELECT
                 t.*,
                 CASE
                     WHEN t.user_id = $1 THEN 'admin'
                     ELSE ts.role
                     END AS role
             FROM tasks t
                      LEFT JOIN task_shares ts
                                ON ts.task_id = t.id AND ts.user_id = $1
             WHERE t.user_id = $1 OR ts.user_id = $1
             ORDER BY t.id ASC`,
            [req.user.id]
        );

        return res.status(200).json(rows.map(formatTask));
    } catch (err) {
        console.error("GET /tasks error:", err);
        return res.status(500).json({ error: "Internal server error" });
    }
});

// ---------------------------------------------------------------------------
// GET /tasks/:id — Return a single accessible task with the user's role
// ---------------------------------------------------------------------------
router.get("/:id", async (req, res) => {
    try {
        const task = await requireTaskAccess(req, res, VALID_SHARE_ROLES);
        if (!task) return;

        return res.status(200).json(formatTask(task));
    } catch (err) {
        console.error("GET /tasks/:id error:", err);
        return res.status(500).json({ error: "Internal server error" });
    }
});

// ---------------------------------------------------------------------------
// POST /tasks — Create a new task (creator automatically gets 'admin' role)
// ---------------------------------------------------------------------------
router.post("/", async (req, res) => {
    const {
        title: rawTitle,
        description: rawDescription = "",
        status = "todo",
        date: rawDate,
        time: rawTime,
    } = req.body || {};

    const titleCheck = validateTitle(rawTitle);
    if (!titleCheck.valid) {
        return res.status(400).json({ error: titleCheck.error });
    }

    const descriptionCheck = validateDescription(rawDescription);
    if (!descriptionCheck.valid) {
        return res.status(400).json({ error: descriptionCheck.error });
    }

    if (!VALID_STATUSES.includes(status)) {
        return res.status(400).json({ error: "Invalid status" });
    }

    const dateCheck = validateDate(rawDate);
    if (!dateCheck.valid) {
        return res.status(400).json({ error: dateCheck.error });
    }

    const timeCheck = validateTime(rawTime);
    if (!timeCheck.valid) {
        return res.status(400).json({ error: timeCheck.error });
    }

    try {
        const { rows } = await pool.query(
            `INSERT INTO tasks (user_id, title, description, status, date, time)
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING *`,
            [
                req.user.id,
                titleCheck.value,
                descriptionCheck.value,
                status,
                dateCheck.value,
                timeCheck.value,
            ]
        );

        return res.status(201).json(formatTask({ ...rows[0], role: "admin" }));
    } catch (err) {
        console.error("POST /tasks error:", err);
        return res.status(500).json({ error: "Internal server error" });
    }
});

// ---------------------------------------------------------------------------
// PATCH /tasks/:id — Update task fields (allowed for 'admin' and 'editor')
// ---------------------------------------------------------------------------
router.patch("/:id", async (req, res) => {
    try {
        const task = await requireTaskAccess(req, res, ["admin", "editor"]);
        if (!task) return;

        const body = req.body || {};
        const updates = [];
        const values = [];

        if (body.title !== undefined) {
            const titleCheck = validateTitle(body.title);
            if (!titleCheck.valid) {
                return res.status(400).json({ error: titleCheck.error });
            }
            values.push(titleCheck.value);
            updates.push(`title = $${values.length}`);
        }

        if (body.description !== undefined) {
            const descriptionCheck = validateDescription(body.description);
            if (!descriptionCheck.valid) {
                return res.status(400).json({ error: descriptionCheck.error });
            }
            values.push(descriptionCheck.value);
            updates.push(`description = $${values.length}`);
        }

        if (body.status !== undefined) {
            if (!VALID_STATUSES.includes(body.status)) {
                return res.status(400).json({ error: "Invalid status" });
            }
            values.push(body.status);
            updates.push(`status = $${values.length}`);
        }

        if (body.date !== undefined) {
            const dateCheck = validateDate(body.date);
            if (!dateCheck.valid) {
                return res.status(400).json({ error: dateCheck.error });
            }
            values.push(dateCheck.value);
            updates.push(`date = $${values.length}`);
        }

        if (body.time !== undefined) {
            const timeCheck = validateTime(body.time);
            if (!timeCheck.valid) {
                return res.status(400).json({ error: timeCheck.error });
            }
            values.push(timeCheck.value);
            updates.push(`time = $${values.length}`);
        }

        if (updates.length === 0) {
            return res.status(400).json({ error: "No valid fields to update" });
        }

        values.push(task.id);
        const { rows } = await pool.query(
            `UPDATE tasks
             SET ${updates.join(", ")}
             WHERE id = $${values.length}
                 RETURNING *`,
            values
        );

        return res.status(200).json(formatTask({ ...rows[0], role: task.role }));
    } catch (err) {
        console.error("PATCH /tasks/:id error:", err);
        return res.status(500).json({ error: "Internal server error" });
    }
});

// ---------------------------------------------------------------------------
// DELETE /tasks/:id — Delete a task and its shares (allowed for 'admin' only)
// ---------------------------------------------------------------------------
router.delete("/:id", async (req, res) => {
    try {
        const task = await requireTaskAccess(req, res, ["admin"]);
        if (!task) return;

        await pool.query("DELETE FROM task_shares WHERE task_id = $1", [task.id]);
        await pool.query("DELETE FROM tasks WHERE id = $1", [task.id]);
        return res.status(204).send();
    } catch (err) {
        console.error("DELETE /tasks/:id error:", err);
        return res.status(500).json({ error: "Internal server error" });
    }
});

// ---------------------------------------------------------------------------
// GET /tasks/:id/shares — List creator and shared users with their roles
// ---------------------------------------------------------------------------
router.get("/:id/shares", async (req, res) => {
    try {
        const task = await requireTaskAccess(req, res, VALID_SHARE_ROLES);
        if (!task) return;

        const creatorResult = await pool.query(
            "SELECT id AS user_id, username, email FROM users WHERE id = $1",
            [task.user_id]
        );

        const sharesResult = await pool.query(
            `SELECT u.id AS user_id, u.username, u.email, ts.role, ts.created_at
             FROM task_shares ts
                      JOIN users u ON u.id = ts.user_id
             WHERE ts.task_id = $1
             ORDER BY u.username ASC`,
            [task.id]
        );

        const collaborators = sharesResult.rows.map((row) => ({
            ...row,
            is_creator: false,
        }));

        if (creatorResult.rows.length > 0) {
            return res.status(200).json([
                { ...creatorResult.rows[0], role: "admin", is_creator: true },
                ...collaborators,
            ]);
        }

        return res.status(200).json(collaborators);
    } catch (err) {
        console.error("GET /tasks/:id/shares error:", err);
        return res.status(500).json({ error: "Internal server error" });
    }
});

// ---------------------------------------------------------------------------
// POST /tasks/:id/shares — Share a task with another user ('admin' only)
// ---------------------------------------------------------------------------
router.post("/:id/shares", async (req, res) => {
    try {
        const task = await requireTaskAccess(req, res, ["admin"]);
        if (!task) return;

        const { userId, identifier, email, username, role } = req.body || {};

        if (!VALID_SHARE_ROLES.includes(role)) {
            return res.status(400).json({ error: "Invalid role. Must be 'admin', 'editor', or 'subscriber'" });
        }

        if (!userId && !identifier && !email && !username) {
            return res.status(400).json({ error: "Target user (userId, identifier, email, or username) is required" });
        }

        const targetUser = await findTargetUser({ userId, identifier, email, username });
        if (!targetUser) {
            return res.status(404).json({ error: "User not found" });
        }

        if (String(targetUser.id) === String(task.user_id)) {
            return res.status(400).json({ error: "Cannot change permissions of the task creator" });
        }

        const { rows } = await pool.query(
            `INSERT INTO task_shares (task_id, user_id, role)
             VALUES ($1, $2, $3)
                 ON CONFLICT (task_id, user_id)
             DO UPDATE SET role = EXCLUDED.role
                                     RETURNING task_id, user_id, role, created_at`,
            [task.id, targetUser.id, role]
        );

        return res.status(201).json({
            ...rows[0],
            username: targetUser.username,
            email: targetUser.email,
        });
    } catch (err) {
        console.error("POST /tasks/:id/shares error:", err);
        return res.status(500).json({ error: "Internal server error" });
    }
});

// ---------------------------------------------------------------------------
// PATCH /tasks/:id/shares/:userId — Update a collaborator's role ('admin' only)
// ---------------------------------------------------------------------------
router.patch("/:id/shares/:userId", async (req, res) => {
    try {
        const task = await requireTaskAccess(req, res, ["admin"]);
        if (!task) return;

        const targetUserId = parsePositiveIntId(req.params.userId);
        if (!targetUserId) {
            return res.status(400).json({ error: "Invalid user id" });
        }

        if (String(targetUserId) === String(task.user_id)) {
            return res.status(400).json({ error: "Cannot change permissions of the task creator" });
        }

        const { role } = req.body || {};
        if (!VALID_SHARE_ROLES.includes(role)) {
            return res.status(400).json({ error: "Invalid role. Must be 'admin', 'editor', or 'subscriber'" });
        }

        const { rows } = await pool.query(
            `UPDATE task_shares ts
             SET role = $1
                 FROM users u
             WHERE ts.task_id = $2
               AND ts.user_id = $3
               AND u.id = ts.user_id
                 RETURNING ts.task_id, ts.user_id, u.username, u.email, ts.role, ts.created_at`,
            [role, task.id, targetUserId]
        );

        if (rows.length === 0) {
            return res.status(404).json({ error: "Share not found" });
        }

        return res.status(200).json(rows[0]);
    } catch (err) {
        console.error("PATCH /tasks/:id/shares/:userId error:", err);
        return res.status(500).json({ error: "Internal server error" });
    }
});

// ---------------------------------------------------------------------------
// DELETE /tasks/:id/shares/:userId — Revoke a user's access ('admin' only)
// ---------------------------------------------------------------------------
router.delete("/:id/shares/:userId", async (req, res) => {
    try {
        const task = await requireTaskAccess(req, res, ["admin"]);
        if (!task) return;

        const targetUserId = parsePositiveIntId(req.params.userId);
        if (!targetUserId) {
            return res.status(400).json({ error: "Invalid user id" });
        }

        if (String(targetUserId) === String(task.user_id)) {
            return res.status(400).json({ error: "Cannot remove the task creator" });
        }

        const { rowCount } = await pool.query(
            "DELETE FROM task_shares WHERE task_id = $1 AND user_id = $2",
            [task.id, targetUserId]
        );

        if (rowCount === 0) {
            return res.status(404).json({ error: "Share not found" });
        }

        return res.status(204).send();
    } catch (err) {
        console.error("DELETE /tasks/:id/shares/:userId error:", err);
        return res.status(500).json({ error: "Internal server error" });
    }
});

module.exports = router;
