process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-tasks-secret";

jest.mock("../src/db", () => ({
    query: jest.fn(),
}));

const request = require("supertest");
const app = require("../src/server");
const pool = require("../src/db");
const { signAccessToken } = require("../src/utils/jwt");

describe("Tasks API (/tasks)", () => {
    const adminToken = signAccessToken({ id: 1, email: "admin@example.com", username: "admin" });
    const editorToken = signAccessToken({ id: 2, email: "editor@example.com", username: "editor" });
    const subscriberToken = signAccessToken({ id: 3, email: "sub@example.com", username: "sub" });

    let consoleErrorSpy;

    beforeEach(() => {
        jest.clearAllMocks();
        consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
        consoleErrorSpy.mockRestore();
    });

    it("serves Swagger UI on GET /api-docs/", async () => {
        const res = await request(app).get("/api-docs/");
        expect(res.statusCode).toBe(200);
    });

    it("returns 401 when accessing /tasks without authentication", async () => {
        const res = await request(app).get("/tasks");
        expect(res.statusCode).toBe(401);
    });

    describe("GET /tasks", () => {
        it("returns an empty array when the user has no accessible tasks", async () => {
            pool.query.mockResolvedValueOnce({ rows: [] });

            const res = await request(app)
                .get("/tasks")
                .set("Authorization", `Bearer ${adminToken}`);

            expect(res.statusCode).toBe(200);
            expect(res.body).toEqual([]);
        });

        it("returns owned and shared tasks with sanitized text and user role", async () => {
            pool.query.mockResolvedValueOnce({
                rows: [
                    {
                        id: 100,
                        user_id: 1,
                        title: "Buy milk<script>alert(1)</script>",
                        description: "2 liters<script>bad()</script>",
                        status: "todo",
                        date: "2026-12-06",
                        time: "10:00:00",
                        role: "admin",
                    },
                    {
                        id: 101,
                        user_id: 5,
                        title: "Shared task",
                        description: "Read only",
                        status: "in-progress",
                        date: null,
                        time: null,
                        role: "subscriber",
                    },
                ],
            });

            const res = await request(app)
                .get("/tasks")
                .set("Authorization", `Bearer ${adminToken}`);

            expect(res.statusCode).toBe(200);
            expect(res.body).toHaveLength(2);
            expect(res.body[0].title).toBe("Buy milk");
            expect(res.body[0].description).toBe("2 liters");
            expect(res.body[0].role).toBe("admin");
            expect(res.body[1].role).toBe("subscriber");
        });

        it("returns 500 on database error", async () => {
            pool.query.mockRejectedValueOnce(new Error("DB error"));

            const res = await request(app)
                .get("/tasks")
                .set("Authorization", `Bearer ${adminToken}`);

            expect(res.statusCode).toBe(500);
        });
    });

    describe("GET /tasks/:id", () => {
        it("returns 400 for an invalid task id", async () => {
            const res = await request(app)
                .get("/tasks/abc")
                .set("Authorization", `Bearer ${adminToken}`);

            expect(res.statusCode).toBe(400);
            expect(res.body.error).toBe("Invalid task id");
        });

        it("returns 404 when task does not exist or user has no access", async () => {
            pool.query.mockResolvedValueOnce({ rows: [] });

            const res = await request(app)
                .get("/tasks/999")
                .set("Authorization", `Bearer ${adminToken}`);

            expect(res.statusCode).toBe(404);
            expect(res.body.error).toBe("Task not found");
        });

        it("returns the task when user has access (e.g. subscriber)", async () => {
            pool.query.mockResolvedValueOnce({
                rows: [
                    {
                        id: 100,
                        user_id: 1,
                        title: "Shared task",
                        description: "Details",
                        status: "todo",
                        date: null,
                        time: null,
                        role: "subscriber",
                    },
                ],
            });

            const res = await request(app)
                .get("/tasks/100")
                .set("Authorization", `Bearer ${subscriberToken}`);

            expect(res.statusCode).toBe(200);
            expect(res.body.role).toBe("subscriber");
        });
    });

    describe("POST /tasks", () => {
        it("creates a task owned by the authenticated user with role 'admin'", async () => {
            pool.query.mockResolvedValueOnce({
                rows: [
                    {
                        id: 1700000000000,
                        user_id: 1,
                        title: "New task",
                        description: "I love to make a task.",
                        status: "in-progress",
                        date: "2026-12-06",
                        time: "14:30",
                    },
                ],
            });

            const res = await request(app)
                .post("/tasks")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({
                    title: "New task",
                    description: "I love to make a task.",
                    status: "in-progress",
                    date: "2026-12-06",
                    time: "14:30",
                });

            expect(res.statusCode).toBe(201);
            expect(res.body.role).toBe("admin");
            expect(res.body.title).toBe("New task");
            expect(pool.query).toHaveBeenCalledWith(
                expect.stringContaining("INSERT INTO tasks"),
                expect.arrayContaining([1, "New task", "I love to make a task.", "in-progress", "2026-12-06", "14:30"])
            );
        });

        it.each([
            ["empty title", { title: "" }, "Invalid title"],
            ["title over 100 chars", { title: "a".repeat(101) }, "Invalid title"],
            ["missing title", {}, "Invalid title"],
            ["description over 500 chars", { title: "Test", description: "a".repeat(501) }, "Invalid description"],
            ["script text in description", { title: "Test", description: "bad <script> content" }, "Invalid description"],
            ["unknown status", { title: "Test", status: "unknown" }, "Invalid status"],
            ["invalid date format", { title: "Test", date: "06-12-2026" }, "Invalid date format"],
            ["invalid time format", { title: "Test", time: "99:99:99:99" }, "Invalid time format"],
        ])("returns 400 for %s", async (_label, payload, expectedError) => {
            const res = await request(app)
                .post("/tasks")
                .set("Authorization", `Bearer ${adminToken}`)
                .send(payload);

            expect(res.statusCode).toBe(400);
            expect(res.body.error).toBe(expectedError);
        });
    });

    describe("PATCH /tasks/:id", () => {
        it("allows an admin to update multiple task fields", async () => {
            pool.query
                .mockResolvedValueOnce({
                    rows: [{ id: 100, user_id: 1, title: "Old", description: "", status: "todo", role: "admin" }],
                })
                .mockResolvedValueOnce({
                    rows: [
                        {
                            id: 100,
                            user_id: 1,
                            title: "Updated title",
                            description: "Updated desc",
                            status: "done",
                            date: null,
                            time: null,
                        },
                    ],
                });

            const res = await request(app)
                .patch("/tasks/100")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({ title: "Updated title", description: "Updated desc", status: "done", date: null, time: null });

            expect(res.statusCode).toBe(200);
            expect(res.body).toMatchObject({
                title: "Updated title",
                description: "Updated desc",
                status: "done",
                role: "admin",
            });
        });

        it("allows an editor to update a shared task", async () => {
            pool.query
                .mockResolvedValueOnce({
                    rows: [{ id: 100, user_id: 1, title: "Old", description: "", status: "todo", role: "editor" }],
                })
                .mockResolvedValueOnce({
                    rows: [{ id: 100, user_id: 1, title: "Old", description: "", status: "in-progress" }],
                });

            const res = await request(app)
                .patch("/tasks/100")
                .set("Authorization", `Bearer ${editorToken}`)
                .send({ status: "in-progress" });

            expect(res.statusCode).toBe(200);
            expect(res.body.status).toBe("in-progress");
            expect(res.body.role).toBe("editor");
        });

        it("returns 403 when a subscriber tries to edit a task", async () => {
            pool.query.mockResolvedValueOnce({
                rows: [{ id: 100, user_id: 1, title: "Old", description: "", status: "todo", role: "subscriber" }],
            });

            const res = await request(app)
                .patch("/tasks/100")
                .set("Authorization", `Bearer ${subscriberToken}`)
                .send({ status: "done" });

            expect(res.statusCode).toBe(403);
            expect(res.body.error).toBe("Insufficient permissions");
        });

        it("returns 400 when no valid update fields are provided", async () => {
            pool.query.mockResolvedValueOnce({
                rows: [{ id: 100, user_id: 1, title: "Old", description: "", status: "todo", role: "admin" }],
            });

            const res = await request(app)
                .patch("/tasks/100")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({});

            expect(res.statusCode).toBe(400);
            expect(res.body.error).toBe("No valid fields to update");
        });

        it("returns 400 when updating with an invalid status", async () => {
            pool.query.mockResolvedValueOnce({
                rows: [{ id: 100, user_id: 1, title: "Old", description: "", status: "todo", role: "admin" }],
            });

            const res = await request(app)
                .patch("/tasks/100")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({ status: "invalid" });

            expect(res.statusCode).toBe(400);
            expect(res.body.error).toBe("Invalid status");
        });

        it("returns 404 when task does not exist", async () => {
            pool.query.mockResolvedValueOnce({ rows: [] });

            const res = await request(app)
                .patch("/tasks/999")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({ status: "done" });

            expect(res.statusCode).toBe(404);
        });
    });

    describe("DELETE /tasks/:id", () => {
        it("allows an admin to delete a task", async () => {
            pool.query
                .mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] })
                .mockResolvedValueOnce({ rowCount: 1 });

            const res = await request(app)
                .delete("/tasks/100")
                .set("Authorization", `Bearer ${adminToken}`);

            expect(res.statusCode).toBe(204);
        });

        it.each([
            ["editor", editorToken, "editor"],
            ["subscriber", subscriberToken, "subscriber"],
        ])("returns 403 when %s tries to delete a task", async (_label, token, role) => {
            pool.query.mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role }] });

            const res = await request(app)
                .delete("/tasks/100")
                .set("Authorization", `Bearer ${token}`);

            expect(res.statusCode).toBe(403);
            expect(res.body.error).toBe("Insufficient permissions");
        });

        it("returns 400 for an invalid task id", async () => {
            const res = await request(app)
                .delete("/tasks/ab")
                .set("Authorization", `Bearer ${adminToken}`);

            expect(res.statusCode).toBe(400);
        });

        it("returns 404 when task is not found", async () => {
            pool.query.mockResolvedValueOnce({ rows: [] });

            const res = await request(app)
                .delete("/tasks/999")
                .set("Authorization", `Bearer ${adminToken}`);

            expect(res.statusCode).toBe(404);
        });
    });
});
