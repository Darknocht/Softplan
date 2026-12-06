const jwt = require("jsonwebtoken");

/**
 * Return the JWT signing secret from environment variables.
 * Throws in production if JWT_SECRET is not configured.
 * @returns {string}
 */
function getJwtSecret() {
    if (process.env.JWT_SECRET) {
        return process.env.JWT_SECRET;
    }
    if (process.env.NODE_ENV === "production") {
        throw new Error("JWT_SECRET environment variable is required in production");
    }
    // Fallback secret for local development and testing only
    return "dev-insecure-jwt-secret";
}

/**
 * Generate a signed JWT access token for an authenticated user.
 * @param {{ id: number|string, email: string, username?: string }} user
 * @returns {string}
 */
function signAccessToken(user) {
    const expiresIn = process.env.JWT_EXPIRES_IN || "24h";
    return jwt.sign(
        { userId: user.id, email: user.email, username: user.username },
        getJwtSecret(),
        { expiresIn }
    );
}

/**
 * Verify and decode a JWT access token.
 * @param {string} token
 * @returns {object}
 */
function verifyAccessToken(token) {
    return jwt.verify(token, getJwtSecret());
}

module.exports = {
    signAccessToken,
    verifyAccessToken,
};
