process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-auth-secret";

jest.mock("../src/db", () => ({
    query: jest.fn(),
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
                    password: "StrongPassword123",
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
            expect(storedHash).not.toBe("StrongPassword123");
            await expect(bcrypt.compare("StrongPassword123", storedHash)).resolves.toBe(true);
        });

        it("returns 400 when username is invalid or contains '@'", async () => {
            const shortRes = await request(app)
                .post("/auth/register")
                .send({ username: "a", email: "a@example.com", password: "StrongPassword123" });
            expect(shortRes.statusCode).toBe(400);

            const atRes = await request(app)
                .post("/auth/register")
                .send({ username: "alexis@home", email: "a@example.com", password: "StrongPassword123" });
            expect(atRes.statusCode).toBe(400);
        });

        it("returns 400 when email is invalid", async () => {
            const res = await request(app)
                .post("/auth/register")
                .send({ username: "alexis", email: "not-an-email", password: "StrongPassword123" });

            expect(res.statusCode).toBe(400);
            expect(res.body.error).toBe("Invalid email");
        });

        it("returns 400 when password is shorter than 8 characters", async () => {
            const res = await request(app)
                .post("/auth/register")
                .send({ username: "alexis", email: "alexis@example.com", password: "short" });

            expect(res.statusCode).toBe(400);
            expect(res.body.error).toMatch(/Password must be between 8 and 128 characters/);
        });

        it("returns 409 when email is already registered", async () => {
            pool.query.mockResolvedValueOnce({ rows: [{ id: 1 }] });

            const res = await request(app)
                .post("/auth/register")
                .send({ username: "alexis", email: "alexis@example.com", password: "StrongPassword123" });

            expect(res.statusCode).toBe(409);
            expect(res.body.error).toBe("Email already in use");
        });

        it("returns 409 when username is already taken", async () => {
            pool.query
                .mockResolvedValueOnce({ rows: [] }) // email check
                .mockResolvedValueOnce({ rows: [{ id: 2 }] }); // username check

            const res = await request(app)
                .post("/auth/register")
                .send({ username: "alexis", email: "new@example.com", password: "StrongPassword123" });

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
                .send({ username: "alexis", email: "new@example.com", password: "StrongPassword123" });

            expect(res.statusCode).toBe(409);
            expect(res.body.error).toBe("Username already in use");
        });

        it("returns 500 on unexpected database errors", async () => {
            pool.query.mockRejectedValueOnce(new Error("DB connection failed"));

            const res = await request(app)
                .post("/auth/register")
                .send({ username: "alexis", email: "new@example.com", password: "StrongPassword123" });

            expect(res.statusCode).toBe(500);
            expect(res.body.error).toBe("Internal server error");
        });
    });

    describe("POST /auth/login", () => {
        it("logs in an existing user with valid email and password", async () => {
            const passwordHash = await bcrypt.hash("MySecretPass1", 4);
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
                .send({ email: "  ALEXIS@Example.com ", password: "MySecretPass1" });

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
                .send({ email: "unknown@example.com", password: "MySecretPass1" });

            expect(res.statusCode).toBe(401);
            expect(res.body.error).toBe("Invalid email or password");
        });

        it("returns 401 when password is incorrect", async () => {
            const passwordHash = await bcrypt.hash("CorrectPassword", 4);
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
                .send({ email: "alexis@example.com", password: "WrongPassword" });

            expect(res.statusCode).toBe(401);
            expect(res.body.error).toBe("Invalid email or password");
        });

        it("returns 500 on unexpected database errors", async () => {
            pool.query.mockRejectedValueOnce(new Error("DB error"));

            const res = await request(app)
                .post("/auth/login")
                .send({ email: "alexis@example.com", password: "MySecretPass1" });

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
    });
});
