process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-middleware-secret";

const authenticateToken = require("../src/middleware/auth");
const { signAccessToken } = require("../src/utils/jwt");

/**
 * Helper to create mock Express req/res/next objects.
 */
function createMockContext(authorizationHeader) {
    const req = {
        headers: authorizationHeader !== undefined ? { authorization: authorizationHeader } : {},
    };
    const res = {
        statusCode: null,
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(payload) {
            this.body = payload;
            return this;
        },
    };
    const next = jest.fn();
    return { req, res, next };
}

describe("authenticateToken middleware", () => {
    it("returns 401 when Authorization header is missing", () => {
        const { req, res, next } = createMockContext(undefined);

        authenticateToken(req, res, next);

        expect(res.statusCode).toBe(401);
        expect(res.body).toEqual({ error: "Authentication token required" });
        expect(next).not.toHaveBeenCalled();
    });

    it("returns 401 when Authorization header format is invalid", () => {
        const { req, res, next } = createMockContext("Basic abc123");

        authenticateToken(req, res, next);

        expect(res.statusCode).toBe(401);
        expect(res.body).toEqual({ error: "Invalid authorization header format" });
        expect(next).not.toHaveBeenCalled();
    });

    it("returns 401 when token is invalid or expired", () => {
        const { req, res, next } = createMockContext("Bearer invalid.jwt.token");

        authenticateToken(req, res, next);

        expect(res.statusCode).toBe(401);
        expect(res.body).toEqual({ error: "Invalid or expired token" });
        expect(next).not.toHaveBeenCalled();
    });

    it("attaches req.user and calls next() for a valid Bearer token", () => {
        const token = signAccessToken({
            id: 7,
            email: "alice@example.com",
            username: "alice",
        });
        const { req, res, next } = createMockContext(`Bearer ${token}`);

        authenticateToken(req, res, next);

        expect(next).toHaveBeenCalledTimes(1);
        expect(req.user).toEqual({
            id: 7,
            email: "alice@example.com",
            username: "alice",
        });
    });
});
