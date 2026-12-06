const { signAccessToken, verifyAccessToken } = require("../src/utils/jwt");

describe("JWT utilities", () => {
    const originalEnv = process.env;

    beforeEach(() => {
        process.env = { ...originalEnv };
    });

    afterAll(() => {
        process.env = originalEnv;
    });

    it("signs and verifies a valid token with user claims", () => {
        process.env.JWT_SECRET = "unit-test-secret";
        process.env.JWT_EXPIRES_IN = "1h";

        const token = signAccessToken({
            id: 42,
            email: "alice@example.com",
            username: "alice",
        });

        const payload = verifyAccessToken(token);
        expect(payload.userId).toBe(42);
        expect(payload.email).toBe("alice@example.com");
        expect(payload.username).toBe("alice");
        expect(payload.exp).toBeDefined();
    });

    it("uses the dev fallback secret when JWT_SECRET is unset outside production", () => {
        delete process.env.JWT_SECRET;
        process.env.NODE_ENV = "test";

        const token = signAccessToken({ id: 1, email: "bob@example.com", username: "bob" });
        const payload = verifyAccessToken(token);

        expect(payload.userId).toBe(1);
    });

    it("throws when JWT_SECRET is missing in production", () => {
        delete process.env.JWT_SECRET;
        process.env.NODE_ENV = "production";

        expect(() =>
            signAccessToken({ id: 1, email: "bob@example.com", username: "bob" })
        ).toThrow("JWT_SECRET environment variable is required in production");
    });

    it("rejects a tampered token", () => {
        process.env.JWT_SECRET = "unit-test-secret";
        const token = signAccessToken({ id: 1, email: "bob@example.com", username: "bob" });
        const tampered = `${token.slice(0, -1)}x`;

        expect(() => verifyAccessToken(tampered)).toThrow();
    });
});
