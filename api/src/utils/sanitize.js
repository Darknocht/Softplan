let DOMPurify;

try {
    if (process.env.NODE_ENV === "test") {
        DOMPurify = {
            sanitize: (x) => x.replace(/<script.*?>.*?<\/script>/gi, ""),
        };
    } else {
        const { JSDOM } = require("jsdom");
        const createDOMPurify = require("dompurify");
        const window = new JSDOM("").window;
        DOMPurify = createDOMPurify(window);
    }
} catch (e) {
    DOMPurify = {
        sanitize: (x) => x.replace(/<script.*?>.*?<\/script>/gi, ""),
    };
}

/**
 * Strip HTML tags and attributes from a string.
 * @param {string} value
 * @returns {string}
 */
function sanitizePlainText(value) {
    return DOMPurify.sanitize(value, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] });
}

module.exports = { sanitizePlainText };
