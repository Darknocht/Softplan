process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-users-secret";

jest.mock("../src/db", () => ({
    query: jest.fn(),
}));

const request = require("supertest");
const app = require("../src/server");
const pool = require("../src/db");
const { signAccessToken } = require("../src/utils/jwt");

describe("Users API (/users)", () => {
    const token = signAccessToken({ id: 1, email: "alexis@example.com", username: "alexis" });
    let consoleErrorSpy;

    beforeEach(() => {
        jest.clearAllMocks();
        consoleErrorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
        consoleErrorSpy.mockRestore();
    });

    it("returns 401 when unauthenticated", async () => {
        const res = await request(app).get("/users/search?q=bob");
        expect(res.statusCode).toBe(401);
    });

    it("returns 400 when query parameter 'q' is missing or empty", async () => {
        const missingRes = await request(app)
            .get("/users/search")
            .set("Authorization", `Bearer ${token}`);
        expect(missingRes.statusCode).toBe(400);

        const emptyRes = await request(app)
            .get("/users/search?q=%20%20")
            .set("Authorization", `Bearer ${token}`);
        expect(emptyRes.statusCode).toBe(400);
    });

    it("returns 400 when query parameter 'q' exceeds 100 characters", async () => {
        const res = await request(app)
            .get(`/users/search?q=${"a".repeat(101)}`)
            .set("Authorization", `Bearer ${token}`);

        expect(res.statusCode).toBe(400);
    });

    it("searches users by username or email, excluding current user and escaping LIKE wildcards", async () => {
        const matchedUsers = [
            { id: 2, username: "bob_100%", email: "bob@example.com" },
        ];
        pool.query.mockResolvedValueOnce({ rows: matchedUsers });

        const res = await request(app)
            .get("/users/search?q=100%25_test")
            .set("Authorization", `Bearer ${token}`);

        expect(res.statusCode).toBe(200);
        expect(res.body).toEqual(matchedUsers);
        expect(pool.query).toHaveBeenCalledWith(
            expect.stringContaining("WHERE id <> $1"),
            [1, "%100\\%\\_test%"]
        );
    });

    it("returns 500 on database error", async () => {
        pool.query.mockRejectedValueOnce(new Error("DB error"));

        const res = await request(app)
            .get("/users/search?q=bob")
            .set("Authorization", `Bearer ${token}`);

        expect(res.statusCode).toBe(500);
    });
});
