describe("sanitizePlainText (src/utils/sanitize.js)", () => {
    const originalEnv = process.env.NODE_ENV;

    afterEach(() => {
        process.env.NODE_ENV = originalEnv;
        jest.resetModules();
        jest.dontMock("jsdom");
        jest.dontMock("dompurify");
    });

    describe("in 'test' environment (process.env.NODE_ENV === 'test')", () => {
        it("strips <script> tags using regex fallback and preserves normal text", () => {
            process.env.NODE_ENV = "test";
            jest.resetModules();

            const { sanitizePlainText } = require("../src/utils/sanitize");

            expect(sanitizePlainText("Hello world")).toBe("Hello world");
            expect(sanitizePlainText("Before<script>alert('xss')</script>After")).toBe("BeforeAfter");
            expect(sanitizePlainText('<SCRIPT type="text/javascript">evil()</SCRIPT>')).toBe("");
        });
    });

    describe("in non-test environment (JSDOM + DOMPurify)", () => {
        it("strips all HTML tags and attributes using DOMPurify", () => {
            process.env.NODE_ENV = "production";
            jest.resetModules();

            const mockSanitize = jest.fn((val) => val.replace(/<[^>]*>/g, ""));
            const mockCreateDOMPurify = jest.fn(() => ({ sanitize: mockSanitize }));
            const mockWindow = { document: {} };
            const MockJSDOM = jest.fn(() => ({ window: mockWindow }));

            jest.doMock("jsdom", () => ({ JSDOM: MockJSDOM }));
            jest.doMock("dompurify", () => mockCreateDOMPurify);

            const { sanitizePlainText } = require("../src/utils/sanitize");
            const result = sanitizePlainText('<p onclick="evil()">Hello <b>world</b></p>');

            expect(MockJSDOM).toHaveBeenCalledWith("");
            expect(mockCreateDOMPurify).toHaveBeenCalledWith(mockWindow);
            expect(mockSanitize).toHaveBeenCalledWith(
                '<p onclick="evil()">Hello <b>world</b></p>',
                { ALLOWED_TAGS: [], ALLOWED_ATTR: [] }
            );
            expect(result).toBe("Hello world");
        });
    });

    describe("when JSDOM or DOMPurify throws during initialization (catch block)", () => {
        it("falls back to regex script stripping", () => {
            process.env.NODE_ENV = "production";
            jest.resetModules();

            jest.doMock("jsdom", () => {
                throw new Error("jsdom failed to load");
            });

            const { sanitizePlainText } = require("../src/utils/sanitize");

            expect(sanitizePlainText("Safe<script>bad()</script>Text")).toBe("SafeText");
            expect(sanitizePlainText("Normal text")).toBe("Normal text");
        });
    });
});
