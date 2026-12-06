const { verifyAccessToken } = require("../utils/jwt");

/**
 * Express middleware that authenticates requests via a Bearer JWT token.
 * Attaches { id, email, username } to req.user when the token is valid.
 */
function authenticateToken(req, res, next) {
    const authHeader = req.headers.authorization;

    if (!authHeader) {
        return res.status(401).json({ error: "Authentication token required" });
    }

    const parts = authHeader.split(" ");
    if (parts.length !== 2 || parts[0] !== "Bearer" || !parts[1]) {
        return res.status(401).json({ error: "Invalid authorization header format" });
    }

    try {
        const payload = verifyAccessToken(parts[1]);
        req.user = {
            id: payload.userId,
            email: payload.email,
            username: payload.username,
        };
        return next();
    } catch (err) {
        return res.status(401).json({ error: "Invalid or expired token" });
    }
}

module.exports = authenticateToken;
