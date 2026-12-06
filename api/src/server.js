const express = require("express");
const cors = require("cors");
const fs = require("fs");
const yaml = require("yaml");
const swaggerUi = require("swagger-ui-express");
const pool = require("./db");
const authRoutes = require("./routes/auth");
const authenticateToken = require("./middleware/auth");

const apiDocsFile = fs.readFileSync("./src/swagger.yaml", "utf8");
const swaggerDocument = yaml.parse(apiDocsFile);

// --- DOMPurify setup (kept identical to the original) ---
let DOMPurify;

try {
    if (process.env.NODE_ENV === "test") {
        DOMPurify = {
            sanitize: (x) => x.replace(/<script.*?>.*?<\/script>/gi, ""),
        };
    } else {
        const { JSDOM } = require("jsdom");
        const createDOMPurify = require("dompurify");
        const window = new JSDOM("").window;
        DOMPurify = createDOMPurify(window);
    }
} catch (e) {
    DOMPurify = {
        sanitize: (x) => x.replace(/<script.*?>.*?<\/script>/gi, ""),
    };
}

const app = express();

app.use(cors());
app.use(express.json());
app.use("/api-docs/", swaggerUi.serve, swaggerUi.setup(swaggerDocument));

// Public authentication endpoints
app.use("/auth", authRoutes);

// ---------------------------------------------------------------------------
// GET /tasks — Return all tasks belonging to the authenticated user
// ---------------------------------------------------------------------------
app.get("/tasks", authenticateToken, async (req, res) => {
    try {
        const { rows } = await pool.query(
            "SELECT * FROM tasks WHERE user_id = $1 ORDER BY id ASC",
            [req.user.id]
        );

        // Sanitize title and description before sending to the client
        const tasks = rows.map((task) => ({
            ...task,
            title: DOMPurify.sanitize(task.title, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] }),
            description: DOMPurify.sanitize(task.description, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] }),
        }));

        res.status(200).json(tasks);
    } catch (err) {
        console.error("GET /tasks error:", err);
        res.status(500).json({ error: "Internal server error" });
    }
});

// ---------------------------------------------------------------------------
// POST /tasks — Create a new task owned by the authenticated user
// ---------------------------------------------------------------------------
app.post("/tasks", authenticateToken, async (req, res) => {
    let { title, description = "", status = "todo", date, time } = req.body || {};

    // Validate title presence and length
    if (typeof title !== "string" || title.length <= 0 || title.length > 100) {
        return res.status(400).json({ error: "Invalid title" });
    }

    // Validate description type and length
    if (typeof description !== "string" || description.length > 500) {
        return res.status(400).json({ error: "Invalid description" });
    }

    // Sanitize inputs
    title = DOMPurify.sanitize(title, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] });
    description = DOMPurify.sanitize(description, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] });

    // Block any remaining script-like content in description
    if (/script.*?/i.test(description)) {
        return res.status(400).json({ error: "Invalid description" });
    }

    // Validate status
    if (!["todo", "in-progress", "done"].includes(status)) {
        return res.status(400).json({ error: "Invalid status" });
    }

    // Validate date format (YYYY-MM-DD)
    if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return res.status(400).json({ error: "Invalid date format" });
    }

    // Validate time format (HH:MM or HH:MM:SS)
    if (time && !/^(\d{2}:\d{2}|\d{2}:\d{2}:\d{2})$/.test(time)) {
        return res.status(400).json({ error: "Invalid time format" });
    }

    try {
        // Use Date.now() as id to stay consistent with the previous behaviour
        const id = Date.now();

        const { rows } = await pool.query(
            `INSERT INTO tasks (id, user_id, title, description, status, date, time)
             VALUES ($1, $2, $3, $4, $5, $6, $7)
             RETURNING *`,
            [id, req.user.id, title, description, status, date ?? null, time ?? null]
        );

        res.status(201).json(rows[0]);
    } catch (err) {
        console.error("POST /tasks error:", err);
        res.status(500).json({ error: "Internal server error" });
    }
});

// ---------------------------------------------------------------------------
// PATCH /tasks/:id — Update the status of a task owned by the authenticated user
// ---------------------------------------------------------------------------
app.patch("/tasks/:id", authenticateToken, async (req, res) => {
    const taskId = Number(req.params.id);
    const { status } = req.body || {};

    if (!Number.isInteger(taskId) || taskId <= 0) {
        return res.status(400).json({ error: "Invalid task id" });
    }

    // Validate status
    if (!["todo", "in-progress", "done"].includes(status)) {
        return res.status(400).json({ error: "Invalid status" });
    }

    try {
        const { rows } = await pool.query(
            `UPDATE tasks
             SET status = $1
             WHERE id = $2 AND user_id = $3
             RETURNING *`,
            [status, taskId, req.user.id]
        );

        if (rows.length === 0) {
            return res.status(404).json({ error: "Task not found" });
        }

        res.status(200).json(rows[0]);
    } catch (err) {
        console.error("PATCH /tasks/:id error:", err);
        res.status(500).json({ error: "Internal server error" });
    }
});

// ---------------------------------------------------------------------------
// DELETE /tasks/:id — Delete a task owned by the authenticated user
// ---------------------------------------------------------------------------
app.delete("/tasks/:id", authenticateToken, async (req, res) => {
    const taskId = Number(req.params.id);

    if (!Number.isInteger(taskId) || taskId <= 0) {
        return res.status(400).json({ error: "Invalid task id" });
    }

    try {
        const { rowCount } = await pool.query(
            "DELETE FROM tasks WHERE id = $1 AND user_id = $2",
            [taskId, req.user.id]
        );

        if (rowCount === 0) {
            return res.status(404).json({ error: "Task not found" });
        }

        res.status(204).send();
    } catch (err) {
        console.error("DELETE /tasks/:id error:", err);
        res.status(500).json({ error: "Internal server error" });
    }
});

module.exports = app;
