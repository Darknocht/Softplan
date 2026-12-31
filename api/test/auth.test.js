process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-auth-secret";

jest.mock("../src/db", () => ({
    query: jest.fn(),
    connect: jest.fn(),
}));

const bcrypt = require("bcryptjs");
const request = require("supertest");
const app = require("../src/server");
const pool = require("../src/db");
const { signAccessToken } = require("../src/utils/jwt");

describe("Auth API (/auth)", () => {
    let consoleErrorSpy;

    beforeEach(() => {
        jest.clearAllMocks();
        consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
        consoleErrorSpy.mockRestore();
    });

    describe("POST /auth/register", () => {
        it("registers a new user, hashes the password, and returns a JWT token", async () => {
            pool.query
                .mockResolvedValueOnce({ rows: [] }) // email check
                .mockResolvedValueOnce({ rows: [] }) // username check
                .mockResolvedValueOnce({
                    rows: [
                        {
                            id: 1,
                            username: "alexis",
                            email: "alexis@example.com",
                            created_at: "2026-12-06T20:00:00.000Z",
                        },
                    ],
                });

            const res = await request(app)
                .post("/auth/register")
                .send({
                    username: "  alexis  ",
                    email: "  ALEXIS@Example.com ",
                    password: "StrongPassword123!",
                });

            expect(res.statusCode).toBe(201);
            expect(res.body.token).toEqual(expect.any(String));
            expect(res.body.user).toEqual({
                id: 1,
                username: "alexis",
                email: "alexis@example.com",
                created_at: "2026-12-06T20:00:00.000Z",
            });
            expect(res.body.user.password_hash).toBeUndefined();

            // Verify that the stored password was hashed with bcrypt
            const insertCall = pool.query.mock.calls[2];
            const storedHash = insertCall[1][2];
            expect(storedHash).not.toBe("StrongPassword123!");
            await expect(bcrypt.compare("StrongPassword123!", storedHash)).resolves.toBe(true);
        });

        it("returns 400 when username is invalid or contains '@'", async () => {
            const noBodyRes = await request(app).post("/auth/register");
            expect(noBodyRes.statusCode).toBe(400);

            const shortRes = await request(app)
                .post("/auth/register")
                .send({ username: "a", email: "a@example.com", password: "StrongPassword123!" });
            expect(shortRes.statusCode).toBe(400);

            const atRes = await request(app)
                .post("/auth/register")
                .send({ username: "alexis@home", email: "a@example.com", password: "StrongPassword123!" });
            expect(atRes.statusCode).toBe(400);
        });

        it("returns 400 when email is invalid", async () => {
            const nonStringRes = await request(app)
                .post("/auth/register")
                .send({ username: "alexis", email: 123, password: "StrongPassword123!" });
            expect(nonStringRes.statusCode).toBe(400);
            expect(nonStringRes.body.error).toBe("Invalid email");

            const res = await request(app)
                .post("/auth/register")
                .send({ username: "alexis", email: "not-an-email", password: "StrongPassword123!" });

            expect(res.statusCode).toBe(400);
            expect(res.body.error).toBe("Invalid email");
        });

        it("returns 400 when password does not meet complexity requirements", async () => {
            const res = await request(app)
                .post("/auth/register")
                .send({ username: "alexis", email: "alexis@example.com", password: "short" });

            expect(res.statusCode).toBe(400);
            expect(res.body.error).toMatch(/Password must contain at least 8 characters/);
        });

        it("returns 409 when email is already registered", async () => {
            pool.query.mockResolvedValueOnce({ rows: [{ id: 1 }] });

            const res = await request(app)
                .post("/auth/register")
                .send({ username: "alexis", email: "alexis@example.com", password: "StrongPassword123!" });

            expect(res.statusCode).toBe(409);
            expect(res.body.error).toBe("Email already in use");
        });

        it("returns 409 when username is already taken", async () => {
            pool.query
                .mockResolvedValueOnce({ rows: [] }) // email check
                .mockResolvedValueOnce({ rows: [{ id: 2 }] }); // username check

            const res = await request(app)
                .post("/auth/register")
                .send({ username: "alexis", email: "new@example.com", password: "StrongPassword123!" });

            expect(res.statusCode).toBe(409);
            expect(res.body.error).toBe("Username already in use");
        });

        it("returns 409 on PostgreSQL unique constraint race condition (23505)", async () => {
            const uniqueErr = Object.assign(new Error("duplicate key"), {
                code: "23505",
                constraint: "idx_users_username_lower",
            });
            pool.query
                .mockResolvedValueOnce({ rows: [] })
                .mockResolvedValueOnce({ rows: [] })
                .mockRejectedValueOnce(uniqueErr);

            const res = await request(app)
                .post("/auth/register")
                .send({ username: "alexis", email: "new@example.com", password: "StrongPassword123!" });

            expect(res.statusCode).toBe(409);
            expect(res.body.error).toBe("Username already in use");

            const emailUniqueErr = Object.assign(new Error("duplicate key"), {
                code: "23505",
            });
            pool.query
                .mockResolvedValueOnce({ rows: [] })
                .mockResolvedValueOnce({ rows: [] })
                .mockRejectedValueOnce(emailUniqueErr);

            const emailRes = await request(app)
                .post("/auth/register")
                .send({ username: "alexis", email: "new@example.com", password: "StrongPassword123!" });

            expect(emailRes.statusCode).toBe(409);
            expect(emailRes.body.error).toBe("Email already in use");
        });

        it("returns 500 on unexpected database errors", async () => {
            pool.query.mockRejectedValueOnce(new Error("DB connection failed"));

            const res = await request(app)
                .post("/auth/register")
                .send({ username: "alexis", email: "new@example.com", password: "StrongPassword123!" });

            expect(res.statusCode).toBe(500);
            expect(res.body.error).toBe("Internal server error");
        });
    });

    describe("POST /auth/login", () => {
        it("logs in an existing user with valid email and password", async () => {
            const passwordHash = await bcrypt.hash("MySecretPass1!", 4);
            pool.query.mockResolvedValueOnce({
                rows: [
                    {
                        id: 10,
                        username: "alexis",
                        email: "alexis@example.com",
                        password_hash: passwordHash,
                        created_at: "2026-12-06T20:00:00.000Z",
                    },
                ],
            });

            const res = await request(app)
                .post("/auth/login")
                .send({ email: "  ALEXIS@Example.com ", password: "MySecretPass1!" });

            expect(res.statusCode).toBe(200);
            expect(res.body.token).toEqual(expect.any(String));
            expect(res.body.user).toEqual({
                id: 10,
                username: "alexis",
                email: "alexis@example.com",
                created_at: "2026-12-06T20:00:00.000Z",
            });
            expect(res.body.user.password_hash).toBeUndefined();
        });

        it("returns 400 when email or password is missing", async () => {
            const noBodyRes = await request(app).post("/auth/login");
            expect(noBodyRes.statusCode).toBe(400);

            const res = await request(app)
                .post("/auth/login")
                .send({ email: "alexis@example.com" });

            expect(res.statusCode).toBe(400);
            expect(res.body.error).toBe("Email and password are required");
        });

        it("returns 401 when email does not exist", async () => {
            pool.query.mockResolvedValueOnce({ rows: [] });

            const res = await request(app)
                .post("/auth/login")
                .send({ email: "unknown@example.com", password: "MySecretPass1!" });

            expect(res.statusCode).toBe(401);
            expect(res.body.error).toBe("Invalid email or password");
        });

        it("returns 401 when password is incorrect", async () => {
            const passwordHash = await bcrypt.hash("CorrectPassword1!", 4);
            pool.query.mockResolvedValueOnce({
                rows: [
                    {
                        id: 10,
                        username: "alexis",
                        email: "alexis@example.com",
                        password_hash: passwordHash,
                        created_at: "2026-12-06T20:00:00.000Z",
                    },
                ],
            });

            const res = await request(app)
                .post("/auth/login")
                .send({ email: "alexis@example.com", password: "WrongPassword1!" });

            expect(res.statusCode).toBe(401);
            expect(res.body.error).toBe("Invalid email or password");
        });

        it("returns 500 on unexpected database errors", async () => {
            pool.query.mockRejectedValueOnce(new Error("DB error"));

            const res = await request(app)
                .post("/auth/login")
                .send({ email: "alexis@example.com", password: "MySecretPass1!" });

            expect(res.statusCode).toBe(500);
        });
    });

    describe("GET /auth/me", () => {
        it("returns 401 without a token", async () => {
            const res = await request(app).get("/auth/me");
            expect(res.statusCode).toBe(401);
        });

        it("returns the authenticated user profile", async () => {
            const token = signAccessToken({ id: 10, email: "alexis@example.com", username: "alexis" });
            pool.query.mockResolvedValueOnce({
                rows: [
                    {
                        id: 10,
                        username: "alexis",
                        email: "alexis@example.com",
                        created_at: "2026-12-06T20:00:00.000Z",
                    },
                ],
            });

            const res = await request(app)
                .get("/auth/me")
                .set("Authorization", `Bearer ${token}`);

            expect(res.statusCode).toBe(200);
            expect(res.body.email).toBe("alexis@example.com");
            expect(pool.query).toHaveBeenCalledWith(
                expect.stringContaining("FROM users WHERE id = $1"),
                [10]
            );
        });

        it("returns 404 when the authenticated user no longer exists", async () => {
            const token = signAccessToken({ id: 99, email: "gone@example.com", username: "gone" });
            pool.query.mockResolvedValueOnce({ rows: [] });

            const res = await request(app)
                .get("/auth/me")
                .set("Authorization", `Bearer ${token}`);

            expect(res.statusCode).toBe(404);
            expect(res.body.error).toBe("User not found");
        });

        it("returns 500 on unexpected database errors", async () => {
            const token = signAccessToken({ id: 10, email: "alexis@example.com", username: "alexis" });
            pool.query.mockRejectedValueOnce(new Error("DB error"));

            const res = await request(app)
                .get("/auth/me")
                .set("Authorization", `Bearer ${token}`);

            expect(res.statusCode).toBe(500);
            expect(res.body.error).toBe("Internal server error");
        });
    });

    describe("PATCH /auth/me", () => {
        const token = signAccessToken({ id: 10, email: "alexis@example.com", username: "alexis" });

        it("returns 401 without a token", async () => {
            const res = await request(app)
                .patch("/auth/me")
                .send({ username: "newalexis" });

            expect(res.statusCode).toBe(401);
        });

        it("updates username without requiring currentPassword and returns a refreshed token", async () => {
            pool.query
                .mockResolvedValueOnce({
                    rows: [
                        {
                            id: 10,
                            username: "alexis",
                            email: "alexis@example.com",
                            password_hash: "hashed",
                        },
                    ],
                }) // fetch current user
                .mockResolvedValueOnce({ rows: [] }) // check username uniqueness
                .mockResolvedValueOnce({
                    rows: [
                        {
                            id: 10,
                            username: "alexis_dev",
                            email: "alexis@example.com",
                            created_at: "2026-12-06T20:00:00.000Z",
                        },
                    ],
                }); // update query

            const res = await request(app)
                .patch("/auth/me")
                .set("Authorization", `Bearer ${token}`)
                .send({ username: "  alexis_dev  " });

            expect(res.statusCode).toBe(200);
            expect(res.body.token).toEqual(expect.any(String));
            expect(res.body.user).toEqual({
                id: 10,
                username: "alexis_dev",
                email: "alexis@example.com",
                created_at: "2026-12-06T20:00:00.000Z",
            });
        });

        it("updates email and password when currentPassword is valid", async () => {
            const oldHash = await bcrypt.hash("OldPassword1!", 4);
            pool.query
                .mockResolvedValueOnce({
                    rows: [
                        {
                            id: 10,
                            username: "alexis",
                            email: "alexis@example.com",
                            password_hash: oldHash,
                        },
                    ],
                }) // fetch current user
                .mockResolvedValueOnce({ rows: [] }) // check email uniqueness
                .mockResolvedValueOnce({
                    rows: [
                        {
                            id: 10,
                            username: "alexis",
                            email: "new@example.com",
                            created_at: "2026-12-06T20:00:00.000Z",
                        },
                    ],
                }); // update query

            const res = await request(app)
                .patch("/auth/me")
                .set("Authorization", `Bearer ${token}`)
                .send({
                    email: "NEW@Example.com",
                    newPassword: "NewStrongPassword1!",
                    currentPassword: "OldPassword1!",
                });

            expect(res.statusCode).toBe(200);
            expect(res.body.token).toEqual(expect.any(String));
            expect(res.body.user.email).toBe("new@example.com");

            // Verify new password was hashed
            const updateCall = pool.query.mock.calls[2];
            const newStoredHash = updateCall[1][1];
            await expect(bcrypt.compare("NewStrongPassword1!", newStoredHash)).resolves.toBe(true);
        });

        it("returns 400 when no valid fields are provided", async () => {
            const noBodyRes = await request(app)
                .patch("/auth/me")
                .set("Authorization", `Bearer ${token}`);
            expect(noBodyRes.statusCode).toBe(400);

            const res = await request(app)
                .patch("/auth/me")
                .set("Authorization", `Bearer ${token}`)
                .send({});

            expect(res.statusCode).toBe(400);
            expect(res.body.error).toBe("No valid fields to update");
        });

        it("returns 400 when username, email, or newPassword format is invalid", async () => {
            const badUsername = await request(app)
                .patch("/auth/me")
                .set("Authorization", `Bearer ${token}`)
                .send({ username: "a@b" });
            expect(badUsername.statusCode).toBe(400);

            const badEmail = await request(app)
                .patch("/auth/me")
                .set("Authorization", `Bearer ${token}`)
                .send({ email: "invalid-email", currentPassword: "OldPassword1!" });
            expect(badEmail.statusCode).toBe(400);

            const badPassword = await request(app)
                .patch("/auth/me")
                .set("Authorization", `Bearer ${token}`)
                .send({ newPassword: "weak", currentPassword: "OldPassword1!" });
            expect(badPassword.statusCode).toBe(400);
        });

        it("returns 400 when changing email or password without currentPassword", async () => {
            const res = await request(app)
                .patch("/auth/me")
                .set("Authorization", `Bearer ${token}`)
                .send({ email: "new@example.com" });

            expect(res.statusCode).toBe(400);
            expect(res.body.error).toBe("Current password is required to change email or password");
        });

        it("returns 401 when currentPassword is incorrect", async () => {
            const oldHash = await bcrypt.hash("OldPassword1!", 4);
            pool.query.mockResolvedValueOnce({
                rows: [
                    {
                        id: 10,
                        username: "alexis",
                        email: "alexis@example.com",
                        password_hash: oldHash,
                    },
                ],
            });

            const res = await request(app)
                .patch("/auth/me")
                .set("Authorization", `Bearer ${token}`)
                .send({
                    newPassword: "NewStrongPassword1!",
                    currentPassword: "WrongPassword1!",
                });

            expect(res.statusCode).toBe(401);
            expect(res.body.error).toBe("Current password is incorrect");
        });

        it("returns 409 when new username or email is already in use", async () => {
            pool.query
                .mockResolvedValueOnce({
                    rows: [
                        {
                            id: 10,
                            username: "alexis",
                            email: "alexis@example.com",
                            password_hash: "hashed",
                        },
                    ],
                })
                .mockResolvedValueOnce({ rows: [{ id: 25 }] }); // conflict on username

            const res = await request(app)
                .patch("/auth/me")
                .set("Authorization", `Bearer ${token}`)
                .send({ username: "taken_user" });

            expect(res.statusCode).toBe(409);
            expect(res.body.error).toBe("Username already in use");

            const oldHash = await bcrypt.hash("OldPassword1!", 4);
            pool.query
                .mockResolvedValueOnce({
                    rows: [
                        {
                            id: 10,
                            username: "alexis",
                            email: "alexis@example.com",
                            password_hash: oldHash,
                        },
                    ],
                })
                .mockResolvedValueOnce({ rows: [{ id: 25 }] }); // conflict on email

            const emailRes = await request(app)
                .patch("/auth/me")
                .set("Authorization", `Bearer ${token}`)
                .send({ email: "taken@example.com", currentPassword: "OldPassword1!" });

            expect(emailRes.statusCode).toBe(409);
            expect(emailRes.body.error).toBe("Email already in use");
        });

        it("returns 409 on PostgreSQL unique constraint race condition (23505)", async () => {
            const usernameErr = Object.assign(new Error("duplicate key"), {
                code: "23505",
                constraint: "idx_users_username_lower",
            });
            pool.query
                .mockResolvedValueOnce({
                    rows: [{ id: 10, username: "alexis", email: "alexis@example.com", password_hash: "hashed" }],
                })
                .mockResolvedValueOnce({ rows: [] })
                .mockRejectedValueOnce(usernameErr);

            const userRes = await request(app)
                .patch("/auth/me")
                .set("Authorization", `Bearer ${token}`)
                .send({ username: "race_user" });

            expect(userRes.statusCode).toBe(409);
            expect(userRes.body.error).toBe("Username already in use");

            const emailErr = Object.assign(new Error("duplicate key"), {
                code: "23505",
            });
            pool.query
                .mockResolvedValueOnce({
                    rows: [{ id: 10, username: "alexis", email: "alexis@example.com", password_hash: "hashed" }],
                })
                .mockResolvedValueOnce({ rows: [] })
                .mockRejectedValueOnce(emailErr);

            const emailRes = await request(app)
                .patch("/auth/me")
                .set("Authorization", `Bearer ${token}`)
                .send({ username: "race_email" });

            expect(emailRes.statusCode).toBe(409);
            expect(emailRes.body.error).toBe("Email already in use");
        });

        it("returns 404 when user no longer exists", async () => {
            pool.query.mockResolvedValueOnce({ rows: [] });

            const res = await request(app)
                .patch("/auth/me")
                .set("Authorization", `Bearer ${token}`)
                .send({ username: "newname" });

            expect(res.statusCode).toBe(404);
            expect(res.body.error).toBe("User not found");
        });

        it("returns 200 without updating DB when submitted values match existing profile", async () => {
            pool.query
                .mockResolvedValueOnce({
                    rows: [
                        {
                            id: 10,
                            username: "alexis",
                            email: "alexis@example.com",
                            password_hash: "hashed",
                        },
                    ],
                })
                .mockResolvedValueOnce({
                    rows: [
                        {
                            id: 10,
                            username: "alexis",
                            email: "alexis@example.com",
                            created_at: "2026-12-06T20:00:00.000Z",
                        },
                    ],
                });

            const res = await request(app)
                .patch("/auth/me")
                .set("Authorization", `Bearer ${token}`)
                .send({ username: "alexis" });

            expect(res.statusCode).toBe(200);
            expect(res.body.user.username).toBe("alexis");
        });

        it("returns 500 on unexpected database errors", async () => {
            pool.query.mockRejectedValueOnce(new Error("DB error"));

            const res = await request(app)
                .patch("/auth/me")
                .set("Authorization", `Bearer ${token}`)
                .send({ username: "newname" });

            expect(res.statusCode).toBe(500);
            expect(res.body.error).toBe("Internal server error");
        });
    });

    describe("DELETE /auth/me", () => {
        const token = signAccessToken({ id: 10, email: "alexis@example.com", username: "alexis" });
        let mockClient;

        beforeEach(() => {
            mockClient = {
                query: jest.fn(),
                release: jest.fn(),
            };
            pool.connect.mockResolvedValue(mockClient);
        });

        it("returns 401 without a token", async () => {
            const res = await request(app)
                .delete("/auth/me")
                .send({ password: "MySecretPass1!" });

            expect(res.statusCode).toBe(401);
        });

        it("returns 400 when password confirmation is missing", async () => {
            const noBodyRes = await request(app)
                .delete("/auth/me")
                .set("Authorization", `Bearer ${token}`);
            expect(noBodyRes.statusCode).toBe(400);

            const res = await request(app)
                .delete("/auth/me")
                .set("Authorization", `Bearer ${token}`)
                .send({});

            expect(res.statusCode).toBe(400);
            expect(res.body.error).toBe("Password confirmation is required");
            expect(pool.connect).not.toHaveBeenCalled();
        });

        it("deletes user shares, tasks, and account inside a transaction and returns 204", async () => {
            const passwordHash = await bcrypt.hash("MySecretPass1!", 4);
            mockClient.query
                .mockResolvedValueOnce({}) // BEGIN
                .mockResolvedValueOnce({
                    rows: [{ id: 10, password_hash: passwordHash }],
                }) // SELECT user
                .mockResolvedValueOnce({}) // DELETE task_shares (user_id)
                .mockResolvedValueOnce({}) // DELETE task_shares (owned tasks)
                .mockResolvedValueOnce({}) // DELETE tasks
                .mockResolvedValueOnce({}) // DELETE users
                .mockResolvedValueOnce({}); // COMMIT

            const res = await request(app)
                .delete("/auth/me")
                .set("Authorization", `Bearer ${token}`)
                .send({ password: "MySecretPass1!" });

            expect(res.statusCode).toBe(204);
            expect(mockClient.query).toHaveBeenNthCalledWith(1, "BEGIN");
            expect(mockClient.query).toHaveBeenLastCalledWith("COMMIT");
            expect(mockClient.release).toHaveBeenCalledTimes(1);
        });

        it("rolls back and returns 401 when password is incorrect", async () => {
            const passwordHash = await bcrypt.hash("CorrectPassword1!", 4);
            mockClient.query
                .mockResolvedValueOnce({}) // BEGIN
                .mockResolvedValueOnce({
                    rows: [{ id: 10, password_hash: passwordHash }],
                }) // SELECT user
                .mockResolvedValueOnce({}); // ROLLBACK

            const res = await request(app)
                .delete("/auth/me")
                .set("Authorization", `Bearer ${token}`)
                .send({ password: "WrongPassword1!" });

            expect(res.statusCode).toBe(401);
            expect(res.body.error).toBe("Invalid password");
            expect(mockClient.query).toHaveBeenLastCalledWith("ROLLBACK");
            expect(mockClient.release).toHaveBeenCalledTimes(1);
        });

        it("rolls back and returns 404 when user is not found", async () => {
            mockClient.query
                .mockResolvedValueOnce({}) // BEGIN
                .mockResolvedValueOnce({ rows: [] }) // SELECT user
                .mockResolvedValueOnce({}); // ROLLBACK

            const res = await request(app)
                .delete("/auth/me")
                .set("Authorization", `Bearer ${token}`)
                .send({ password: "MySecretPass1!" });

            expect(res.statusCode).toBe(404);
            expect(res.body.error).toBe("User not found");
            expect(mockClient.query).toHaveBeenLastCalledWith("ROLLBACK");
            expect(mockClient.release).toHaveBeenCalledTimes(1);
        });

        it("rolls back and returns 500 on unexpected database errors", async () => {
            mockClient.query
                .mockResolvedValueOnce({}) // BEGIN
                .mockRejectedValueOnce(new Error("DB delete failure")) // SELECT fails
                .mockResolvedValueOnce({}); // ROLLBACK

            const res = await request(app)
                .delete("/auth/me")
                .set("Authorization", `Bearer ${token}`)
                .send({ password: "MySecretPass1!" });

            expect(res.statusCode).toBe(500);
            expect(res.body.error).toBe("Internal server error");
            expect(mockClient.query).toHaveBeenLastCalledWith("ROLLBACK");
            expect(mockClient.release).toHaveBeenCalledTimes(1);
        });
    });
});
