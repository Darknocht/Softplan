const express = require("express");
const pool = require("../db");
const authenticateToken = require("../middleware/auth");
const { sanitizePlainText } = require("../utils/sanitize");

const router = express.Router();
router.use(authenticateToken);

// Only the recipient sees the invitation. Never expose the task body before acceptance.
router.get("/", async (req, res) => {
    try {
        const { rows } = await pool.query(
            `SELECT i.id, i.role, i.created_at, t.title, u.username AS inviter
             FROM task_invitations i
             JOIN users u ON u.id = i.invited_by
             JOIN tasks t ON t.id = i.task_id
             WHERE i.user_id = $1
             ORDER BY i.created_at DESC, i.id DESC`, [req.user.id]
        );
        res.json(rows.map(row => ({ ...row, title: sanitizePlainText(row.title) })));
    } catch (error) {
        console.error("GET /invitations error:", error);
        res.status(500).json({ error: "Could not load invitations" });
    }
});

router.post("/:invitationId/:decision", async (req, res) => {
    const { invitationId, decision } = req.params;
    if (!/^[1-9][0-9]*$/.test(invitationId) || !Number.isSafeInteger(Number(invitationId)) ||
        !["accept", "decline"].includes(decision)) {
        return res.status(400).json({ error: "Invalid invitation or decision" });
    }
    try {
        // Consuming the invitation and granting its stored role are one atomic operation.
        // A missing, cancelled, foreign or already processed invitation never grants access.
        const sql = decision === "accept"
            ? `WITH accepted AS (
                   DELETE FROM task_invitations i USING tasks t
                   WHERE i.id = $1 AND i.user_id = $2 AND t.id = i.task_id
                     AND t.user_id <> i.user_id
                     AND (t.user_id = i.invited_by OR EXISTS (
                         SELECT 1 FROM task_shares s WHERE s.task_id = i.task_id
                         AND s.user_id = i.invited_by AND s.role = 'admin'
                     ))
                   RETURNING i.task_id, i.user_id, i.role
               )
               INSERT INTO task_shares (task_id, user_id, role)
               SELECT task_id, user_id, role FROM accepted
               ON CONFLICT (task_id, user_id) DO NOTHING`
            : "DELETE FROM task_invitations WHERE id = $1 AND user_id = $2";
        const { rowCount } = await pool.query(sql, [invitationId, req.user.id]);
        if (!rowCount) return res.status(404).json({ error: "Invitation unavailable" });
        res.sendStatus(204);
    } catch (error) {
        console.error("Invitation response failed:", error);
        res.status(500).json({ error: "Could not respond to invitation" });
    }
});

module.exports = router;
