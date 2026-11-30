const express = require("express");
const cors = require("cors");
const fs = require("fs");
const yaml = require("yaml");
const swaggerUi = require("swagger-ui-express");
const pool = require("./db");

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

// ---------------------------------------------------------------------------
// GET /tasks — Return all tasks ordered by id
// ---------------------------------------------------------------------------
app.get("/tasks", async (req, res) => {
    try {
        const { rows } = await pool.query("SELECT * FROM tasks ORDER BY id ASC");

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
// POST /tasks — Create a new task
// ---------------------------------------------------------------------------
app.post("/tasks", async (req, res) => {
    let { title, description = "", status = "todo", date, time } = req.body;

    // Validate title length
    if (title.length <= 0 || title.length > 100) {
        return res.status(400).json({ error: "Invalid title" });
    }

    // Validate description length
    if (description.length > 500) {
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
        // Use Date.now() as id to stay consistent with the previous JSON behaviour
        const id = Date.now();

        const { rows } = await pool.query(
            `INSERT INTO tasks (id, title, description, status, date, time)
             VALUES ($1, $2, $3, $4, $5, $6)
             RETURNING *`,
            [id, title, description, status, date ?? null, time ?? null]
        );

        res.status(201).json(rows[0]);
    } catch (err) {
        console.error("POST /tasks error:", err);
        res.status(500).json({ error: "Internal server error" });
    }
});

// ---------------------------------------------------------------------------
// PATCH /tasks/:id — Update the status of a task
// ---------------------------------------------------------------------------
app.patch("/tasks/:id", async (req, res) => {
    const { id } = req.params;
    const { status } = req.body;

    // Validate status
    if (!["todo", "in-progress", "done"].includes(status)) {
        return res.status(400).json({ error: "Invalid status" });
    }

    try {
        const { rows } = await pool.query(
            `UPDATE tasks SET status = $1 WHERE id = $2 RETURNING *`,
            [status, Number(id)]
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
// DELETE /tasks/:id — Delete a task
// ---------------------------------------------------------------------------
app.delete("/tasks/:id", async (req, res) => {
    const { id } = req.params;

    try {
        const { rowCount } = await pool.query(
            "DELETE FROM tasks WHERE id = $1",
            [Number(id)]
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
