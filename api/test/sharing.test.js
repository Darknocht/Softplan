process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-sharing-secret";

jest.mock("../src/db", () => ({
    query: jest.fn(),
}));

const request = require("supertest");
const app = require("../src/server");
const pool = require("../src/db");
const { signAccessToken } = require("../src/utils/jwt");

describe("Task Sharing API (/tasks/:id/shares)", () => {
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

    describe("GET /tasks/:id/shares", () => {
        it("returns the creator and collaborators for any user with task access", async () => {
            pool.query
                .mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "subscriber" }] })
                .mockResolvedValueOnce({
                    rows: [{ user_id: 1, username: "admin", email: "admin@example.com" }],
                })
                .mockResolvedValueOnce({
                    rows: [
                        {
                            user_id: 3,
                            username: "sub",
                            email: "sub@example.com",
                            role: "subscriber",
                            created_at: "2026-12-06T20:00:00.000Z",
                        },
                    ],
                });

            const res = await request(app)
                .get("/tasks/100/shares")
                .set("Authorization", `Bearer ${subscriberToken}`);

            expect(res.statusCode).toBe(200);
            expect(res.body).toEqual([
                {
                    user_id: 1,
                    username: "admin",
                    email: "admin@example.com",
                    role: "admin",
                    is_creator: true,
                },
                {
                    user_id: 3,
                    username: "sub",
                    email: "sub@example.com",
                    role: "subscriber",
                    created_at: "2026-12-06T20:00:00.000Z",
                    is_creator: false,
                },
            ]);
        });

        it("returns 404 when the task does not exist or user has no access", async () => {
            pool.query.mockResolvedValueOnce({ rows: [] });

            const res = await request(app)
                .get("/tasks/100/shares")
                .set("Authorization", `Bearer ${adminToken}`);

            expect(res.statusCode).toBe(404);
        });
    });

    describe("POST /tasks/:id/shares", () => {
        it("allows an admin to invite a collaborator by identifier (username or email)", async () => {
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
                .send({ identifier: "editor", role: "editor" });

            expect(res.statusCode).toBe(201);
            expect(res.body).toEqual({
                invitation_id: "33",
                task_id: 100,
                user_id: 2,
                username: "editor",
                email: "editor@example.com",
                role: "editor",
                created_at: "2026-12-06T20:00:00.000Z",
            });
        });

        it("allows an admin to invite a collaborator by userId", async () => {
            pool.query
                .mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] })
                .mockResolvedValueOnce({
                    rows: [{ id: 3, username: "sub", email: "sub@example.com" }],
                })
                .mockResolvedValueOnce({
                    rows: [
                        {
                            invitation_id: "33",
                            task_id: 100,
                            user_id: 3,
                            role: "subscriber",
                            created_at: "2026-12-06T20:00:00.000Z",
                        },
                    ],
                });

            const res = await request(app)
                .post("/tasks/100/shares")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({ userId: 3, role: "subscriber" });

            expect(res.statusCode).toBe(201);
            expect(res.body.role).toBe("subscriber");
        });

        it.each([
            ["editor", editorToken, "editor"],
            ["subscriber", subscriberToken, "subscriber"],
        ])("returns 403 when %s tries to share a task", async (_label, token, role) => {
            pool.query.mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role }] });

            const res = await request(app)
                .post("/tasks/100/shares")
                .set("Authorization", `Bearer ${token}`)
                .send({ identifier: "someone", role: "subscriber" });

            expect(res.statusCode).toBe(403);
            expect(res.body.error).toBe("Insufficient permissions");
        });

        it("returns 400 when role is invalid", async () => {
            pool.query.mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] });

            const res = await request(app)
                .post("/tasks/100/shares")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({ identifier: "editor", role: "owner" });

            expect(res.statusCode).toBe(400);
            expect(res.body.error).toMatch(/Invalid role/);
        });

        it("returns 400 when no target user field is provided", async () => {
            pool.query.mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] });

            const res = await request(app)
                .post("/tasks/100/shares")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({ role: "editor" });

            expect(res.statusCode).toBe(400);
        });

        it("returns 404 when target user does not exist", async () => {
            pool.query
                .mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] })
                .mockResolvedValueOnce({ rows: [] });

            const res = await request(app)
                .post("/tasks/100/shares")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({ email: "nobody@example.com", role: "editor" });

            expect(res.statusCode).toBe(404);
            expect(res.body.error).toBe("User not found");
        });

        it("returns 400 when trying to change permissions of the task creator", async () => {
            pool.query
                .mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] })
                .mockResolvedValueOnce({
                    rows: [{ id: 1, username: "admin", email: "admin@example.com" }],
                });

            const res = await request(app)
                .post("/tasks/100/shares")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({ username: "admin", role: "subscriber" });

            expect(res.statusCode).toBe(400);
            expect(res.body.error).toBe("Cannot change permissions of the task creator");
        });
    });

    describe("PATCH /tasks/:id/shares/:userId", () => {
        it("allows an admin to update a collaborator's role", async () => {
            pool.query
                .mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] })
                .mockResolvedValueOnce({
                    rows: [
                        {
                            task_id: 100,
                            user_id: 2,
                            username: "editor",
                            email: "editor@example.com",
                            role: "admin",
                            created_at: "2026-12-06T20:00:00.000Z",
                        },
                    ],
                });

            const res = await request(app)
                .patch("/tasks/100/shares/2")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({ role: "admin" });

            expect(res.statusCode).toBe(200);
            expect(res.body.role).toBe("admin");
        });

        it("returns 403 when an editor tries to change collaborator permissions", async () => {
            pool.query.mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "editor" }] });

            const res = await request(app)
                .patch("/tasks/100/shares/3")
                .set("Authorization", `Bearer ${editorToken}`)
                .send({ role: "admin" });

            expect(res.statusCode).toBe(403);
        });

        it("returns 400 when targeting the task creator", async () => {
            pool.query.mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] });

            const res = await request(app)
                .patch("/tasks/100/shares/1")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({ role: "subscriber" });

            expect(res.statusCode).toBe(400);
            expect(res.body.error).toBe("Cannot change permissions of the task creator");
        });

        it("returns 404 when the share record does not exist", async () => {
            pool.query
                .mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] })
                .mockResolvedValueOnce({ rows: [] });

            const res = await request(app)
                .patch("/tasks/100/shares/99")
                .set("Authorization", `Bearer ${adminToken}`)
                .send({ role: "editor" });

            expect(res.statusCode).toBe(404);
            expect(res.body.error).toBe("Share not found");
        });
    });

    describe("DELETE /tasks/:id/shares/:userId", () => {
        it("allows an admin to revoke a collaborator's access", async () => {
            pool.query
                .mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] })
                .mockResolvedValueOnce({ rowCount: 1 });

            const res = await request(app)
                .delete("/tasks/100/shares/2")
                .set("Authorization", `Bearer ${adminToken}`);

            expect(res.statusCode).toBe(204);
        });

        it("returns 403 when an editor tries to remove a collaborator", async () => {
            pool.query.mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "editor" }] });

            const res = await request(app)
                .delete("/tasks/100/shares/3")
                .set("Authorization", `Bearer ${editorToken}`);

            expect(res.statusCode).toBe(403);
        });

        it("returns 400 when trying to remove the task creator", async () => {
            pool.query.mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] });

            const res = await request(app)
                .delete("/tasks/100/shares/1")
                .set("Authorization", `Bearer ${adminToken}`);

            expect(res.statusCode).toBe(400);
            expect(res.body.error).toBe("Cannot remove the task creator");
        });

        it("returns 404 when the share does not exist", async () => {
            pool.query
                .mockResolvedValueOnce({ rows: [{ id: 100, user_id: 1, role: "admin" }] })
                .mockResolvedValueOnce({ rowCount: 0 });

            const res = await request(app)
                .delete("/tasks/100/shares/99")
                .set("Authorization", `Bearer ${adminToken}`);

            expect(res.statusCode).toBe(404);
        });
    });
});
