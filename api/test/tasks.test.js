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
                        title: null,
                        description: null,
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
            expect(res.body[1].title).toBe("");
            expect(res.body[1].description).toBe("");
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

        it("returns 500 on database error", async () => {
            pool.query.mockRejectedValueOnce(new Error("DB error"));

            const res = await request(app)
                .get("/tasks/100")
                .set("Authorization", `Bearer ${adminToken}`);

            expect(res.statusCode).toBe(500);
        });
    });

    describe("POST /tasks", () => {
        it("creates a task owned by the authenticated user with role 'admin'", async () => {
            pool.query.mockResolvedValueOnce({
                rows: [
                    {
                        id: 1,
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
                    title: "  New task  ",
                    description: "I love to make a task.",
                    status: "in-progress",
                    date: "2026-12-06",
                    time: "14:30",
                });

            expect(res.statusCode).toBe(201);
            expect(res.body.role).toBe("admin");
            expect(res.body.title).toBe("New task");
        });

        it.each([
            ["no request body", undefined, "Invalid title"],
            ["empty title", { title: "   " }, "Invalid title"],
            ["title over 100 chars", { title: "a".repeat(101) }, "Invalid title"],
            ["missing title", {}, "Invalid title"],
            ["description over 500 chars", { title: "Test", description: "a".repeat(501) }, "Invalid description"],
            ["script text in description", { title: "Test", description: "bad <script> content" }, "Invalid description"],
            ["unknown status", { title: "Test", status: "unknown" }, "Invalid status"],
            ["non-string date", { title: "Test", date: 12345 }, "Invalid date format"],
            ["invalid date format", { title: "Test", date: "06-12-2026" }, "Invalid date format"],
            ["impossible calendar date", { title: "Test", date: "2026-02-31" }, "Invalid date format"],
            ["invalid time format", { title: "Test", time: "25:99" }, "Invalid time format"],
        ])("returns 400 for %s", async (_label, payload, expectedError) => {
            const req = request(app)
                .post("/tasks")
                .set("Authorization", `Bearer ${adminToken}`);
            const res = payload === undefined ? await req : await req.send(payload);

            expect(res.statusCode).toBe(400);
            expect(res.body.error).toBe(expectedError);
        });

        it("returns 500 on database error", async () => {
            pool.query.mockRejectedValueOnce(new Error("DB error"));

            const res = await request(app)
                .post("/tasks")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({ title: "Valid task" });

            expect(res.statusCode).toBe(500);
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

            const noBodyRes = await request(app)
                .patch("/tasks/100")
                .set("Authorization", `Bearer ${adminToken}`);
            expect(noBodyRes.statusCode).toBe(400);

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

        it.each([
            ["invalid title", { title: "" }, "Invalid title"],
            ["invalid description", { description: "a".repeat(501) }, "Invalid description"],
            ["invalid status", { status: "invalid" }, "Invalid status"],
            ["invalid date", { date: "2026-99-99" }, "Invalid date format"],
            ["invalid time", { time: "invalid" }, "Invalid time format"],
        ])("returns 400 when updating with %s", async (_label, payload, expectedError) => {
            pool.query.mockResolvedValueOnce({
                rows: [{ id: 100, user_id: 1, title: "Old", description: "", status: "todo", role: "admin" }],
            });

            const res = await request(app)
                .patch("/tasks/100")
                .set("Authorization", `Bearer ${adminToken}`)
                .send(payload);

            expect(res.statusCode).toBe(400);
            expect(res.body.error).toBe(expectedError);
        });

        it("returns 404 when task does not exist", async () => {
            pool.query.mockResolvedValueOnce({ rows: [] });

            const res = await request(app)
                .patch("/tasks/999")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({ status: "done" });

            expect(res.statusCode).toBe(404);
        });

        it("returns 500 on database error", async () => {
            pool.query.mockRejectedValueOnce(new Error("DB error"));

            const res = await request(app)
                .patch("/tasks/100")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({ status: "done" });

            expect(res.statusCode).toBe(500);
        });
    });

    describe("DELETE /tasks/:id", () => {
        it("allows an admin to delete a task and its shares", async () => {
            pool.query
                .mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] })
                .mockResolvedValueOnce({ rowCount: 2 }) // DELETE task_shares
                .mockResolvedValueOnce({ rowCount: 1 }); // DELETE tasks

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

        it("returns 500 on database error", async () => {
            pool.query.mockRejectedValueOnce(new Error("DB error"));

            const res = await request(app)
                .delete("/tasks/100")
                .set("Authorization", `Bearer ${adminToken}`);

            expect(res.statusCode).toBe(500);
        });
    });

    describe("GET /tasks/:id/shares", () => {
        it("returns creator and collaborators with their roles", async () => {
            pool.query
                .mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] })
                .mockResolvedValueOnce({
                    rows: [{ user_id: 1, username: "admin", email: "admin@example.com" }],
                })
                .mockResolvedValueOnce({
                    rows: [
                        {
                            user_id: 2,
                            username: "editor",
                            email: "editor@example.com",
                            role: "editor",
                            created_at: "2026-12-06T20:00:00.000Z",
                        },
                    ],
                });

            const res = await request(app)
                .get("/tasks/100/shares")
                .set("Authorization", `Bearer ${adminToken}`);

            expect(res.statusCode).toBe(200);
            expect(res.body).toEqual([
                { user_id: 1, username: "admin", email: "admin@example.com", role: "admin", is_creator: true },
                {
                    user_id: 2,
                    username: "editor",
                    email: "editor@example.com",
                    role: "editor",
                    created_at: "2026-12-06T20:00:00.000Z",
                    is_creator: false,
                },
            ]);
        });

        it("returns collaborators only when creator record is absent", async () => {
            pool.query
                .mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] })
                .mockResolvedValueOnce({ rows: [] })
                .mockResolvedValueOnce({
                    rows: [
                        {
                            user_id: 2,
                            username: "editor",
                            email: "editor@example.com",
                            role: "editor",
                            created_at: "2026-12-06T20:00:00.000Z",
                        },
                    ],
                });

            const res = await request(app)
                .get("/tasks/100/shares")
                .set("Authorization", `Bearer ${adminToken}`);

            expect(res.statusCode).toBe(200);
            expect(res.body).toEqual([
                {
                    user_id: 2,
                    username: "editor",
                    email: "editor@example.com",
                    role: "editor",
                    created_at: "2026-12-06T20:00:00.000Z",
                    is_creator: false,
                },
            ]);
        });

        it("returns 500 on database error", async () => {
            pool.query.mockRejectedValueOnce(new Error("DB error"));

            const res = await request(app)
                .get("/tasks/100/shares")
                .set("Authorization", `Bearer ${adminToken}`);

            expect(res.statusCode).toBe(500);
        });
    });

    describe("POST /tasks/:id/shares", () => {
        it.each([
            ["userId", { userId: 2, role: "editor" }],
            ["identifier", { identifier: "editor@example.com", role: "editor" }],
            ["email", { email: "editor@example.com", role: "editor" }],
            ["username", { username: "editor", role: "editor" }],
        ])("creates an invitation using %s", async (_field, payload) => {
            pool.query
                .mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] })
                .mockResolvedValueOnce({
                    rows: [{ id: 2, username: "editor", email: "editor@example.com" }],
                })
                .mockResolvedValueOnce({
                    rows: [
                        {
                            invitation_id: "33",
                            task_id: 100,
                            user_id: 2,
                            role: "editor",
                            created_at: "2026-12-06T20:00:00.000Z",
                        },
                    ],
                });

            const res = await request(app)
                .post("/tasks/100/shares")
                .set("Authorization", `Bearer ${adminToken}`)
                .send(payload);

            expect(res.statusCode).toBe(201);
            expect(res.body).toMatchObject({
                invitation_id: "33",
                task_id: 100,
                user_id: 2,
                username: "editor",
                email: "editor@example.com",
                role: "editor",
            });
        });

        it("returns 400 when role is invalid or target user is missing", async () => {
            pool.query.mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] });
            const noBody = await request(app)
                .post("/tasks/100/shares")
                .set("Authorization", `Bearer ${adminToken}`);
            expect(noBody.statusCode).toBe(400);

            pool.query.mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] });
            const badRole = await request(app)
                .post("/tasks/100/shares")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({ userId: 2, role: "owner" });
            expect(badRole.statusCode).toBe(400);

            pool.query.mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] });
            const missingTarget = await request(app)
                .post("/tasks/100/shares")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({ role: "editor" });
            expect(missingTarget.statusCode).toBe(400);
        });

        it.each([
            ["userId", { userId: 999, role: "subscriber" }],
            ["identifier", { identifier: "ghost@example.com", role: "subscriber" }],
            ["username", { username: "ghost", role: "subscriber" }],
        ])("returns 404 when target user does not exist by %s", async (_field, payload) => {
            pool.query
                .mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] })
                .mockResolvedValueOnce({ rows: [] });

            const res = await request(app)
                .post("/tasks/100/shares")
                .set("Authorization", `Bearer ${adminToken}`)
                .send(payload);

            expect(res.statusCode).toBe(404);
            expect(res.body.error).toBe("User not found");
        });

        it("returns 404 when target user field is whitespace only", async () => {
            pool.query.mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] });

            const res = await request(app)
                .post("/tasks/100/shares")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({ username: "   ", role: "subscriber" });

            expect(res.statusCode).toBe(404);
            expect(res.body.error).toBe("User not found");
        });

        it("returns 400 when a non-creator admin tries to invite themselves", async () => {
            pool.query
                .mockResolvedValueOnce({ rows: [{ id: 100, user_id: 99, role: "admin" }] })
                .mockResolvedValueOnce({
                    rows: [{ id: 1, username: "admin", email: "admin@example.com" }],
                });

            const res = await request(app)
                .post("/tasks/100/shares")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({ userId: 1, role: "editor" });

            expect(res.statusCode).toBe(400);
            expect(res.body.error).toBe("You cannot invite yourself");
        });

        it("returns 400 when trying to share with the task creator", async () => {
            pool.query
                .mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] })
                .mockResolvedValueOnce({
                    rows: [{ id: 1, username: "admin", email: "admin@example.com" }],
                });

            const res = await request(app)
                .post("/tasks/100/shares")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({ userId: 1, role: "editor" });

            expect(res.statusCode).toBe(400);
            expect(res.body.error).toBe("Cannot change permissions of the task creator");
        });

        it("returns 500 on database error", async () => {
            pool.query.mockRejectedValueOnce(new Error("DB error"));

            const res = await request(app)
                .post("/tasks/100/shares")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({ userId: 2, role: "editor" });

            expect(res.statusCode).toBe(500);
        });
    });

    describe("PATCH /tasks/:id/shares/:userId", () => {
        it("updates a collaborator's role", async () => {
            pool.query
                .mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] })
                .mockResolvedValueOnce({
                    rows: [
                        {
                            task_id: 100,
                            user_id: 2,
                            username: "editor",
                            email: "editor@example.com",
                            role: "subscriber",
                            created_at: "2026-12-06T20:00:00.000Z",
                        },
                    ],
                });

            const res = await request(app)
                .patch("/tasks/100/shares/2")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({ role: "subscriber" });

            expect(res.statusCode).toBe(200);
            expect(res.body.role).toBe("subscriber");
        });

        it("returns 400 for invalid userId, creator userId, or invalid role", async () => {
            pool.query.mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] });
            const noBody = await request(app)
                .patch("/tasks/100/shares/2")
                .set("Authorization", `Bearer ${adminToken}`);
            expect(noBody.statusCode).toBe(400);

            pool.query.mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] });
            const badId = await request(app)
                .patch("/tasks/100/shares/abc")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({ role: "editor" });
            expect(badId.statusCode).toBe(400);

            pool.query.mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] });
            const creatorId = await request(app)
                .patch("/tasks/100/shares/1")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({ role: "editor" });
            expect(creatorId.statusCode).toBe(400);

            pool.query.mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] });
            const badRole = await request(app)
                .patch("/tasks/100/shares/2")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({ role: "invalid" });
            expect(badRole.statusCode).toBe(400);
        });

        it("returns 404 when share does not exist", async () => {
            pool.query
                .mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] })
                .mockResolvedValueOnce({ rows: [] });

            const res = await request(app)
                .patch("/tasks/100/shares/2")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({ role: "editor" });

            expect(res.statusCode).toBe(404);
            expect(res.body.error).toBe("Share not found");
        });

        it("returns 500 on database error", async () => {
            pool.query.mockRejectedValueOnce(new Error("DB error"));

            const res = await request(app)
                .patch("/tasks/100/shares/2")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({ role: "editor" });

            expect(res.statusCode).toBe(500);
        });
    });

    describe("DELETE /tasks/:id/shares/:userId", () => {
        it("revokes a collaborator's access and returns 204", async () => {
            pool.query
                .mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] })
                .mockResolvedValueOnce({ rowCount: 1 });

            const res = await request(app)
                .delete("/tasks/100/shares/2")
                .set("Authorization", `Bearer ${adminToken}`);

            expect(res.statusCode).toBe(204);
        });

        it("returns 400 for invalid userId or creator userId", async () => {
            pool.query.mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] });
            const badId = await request(app)
                .delete("/tasks/100/shares/abc")
                .set("Authorization", `Bearer ${adminToken}`);
            expect(badId.statusCode).toBe(400);

            pool.query.mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] });
            const creatorId = await request(app)
                .delete("/tasks/100/shares/1")
                .set("Authorization", `Bearer ${adminToken}`);
            expect(creatorId.statusCode).toBe(400);
        });

        it("returns 404 when share does not exist", async () => {
            pool.query
                .mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] })
                .mockResolvedValueOnce({ rowCount: 0 });

            const res = await request(app)
                .delete("/tasks/100/shares/2")
                .set("Authorization", `Bearer ${adminToken}`);

            expect(res.statusCode).toBe(404);
            expect(res.body.error).toBe("Share not found");
        });

        it("returns 500 on database error", async () => {
            pool.query.mockRejectedValueOnce(new Error("DB error"));

            const res = await request(app)
                .delete("/tasks/100/shares/2")
                .set("Authorization", `Bearer ${adminToken}`);

            expect(res.statusCode).toBe(500);
        });
    });
});
