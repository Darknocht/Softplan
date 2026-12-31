process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-invitation-secret";

jest.mock("../src/db", () => ({ query: jest.fn() }));
const request = require("supertest");
const app = require("../src/server");
const pool = require("../src/db");
const { signAccessToken } = require("../src/utils/jwt");

const token = signAccessToken({ id: 2, username: "TestMember", email: "m@example.test" });
const call = (method, path) => request(app)[method](path).set("Authorization", `Bearer ${token}`);
const access = (role) => pool.query.mockResolvedValueOnce({ rows: [{ id: 8, user_id: 1, role }] });

beforeEach(() => pool.query.mockReset());
afterEach(() => jest.restoreAllMocks());

describe("Invitation inbox", () => {
    it("requires a session", async () => {
        await request(app).get("/invitations").expect(401);
        expect(pool.query).not.toHaveBeenCalled();
    });

    it("queries only the authenticated member's inbox", async () => {
        const row = { id: "33", title: "Demo", role: "editor", inviter: "Owner" };
        pool.query.mockResolvedValueOnce({ rows: [row] });
        await call("get", "/invitations?userId=1").expect(200, [row]);
        expect(pool.query).toHaveBeenCalledWith(expect.stringContaining("WHERE i.user_id = $1"), [2]);
    });

    it.each(["0/accept", "x/decline", "33/other", "12345678901234567890/accept"])(
        "rejects invalid path %s", async path => {
            await call("post", "/invitations/" + path).expect(400);
            expect(pool.query).not.toHaveBeenCalled();
        }
    );

    it.each(["accept", "decline"])("returns 404 for unavailable invitations on %s", async decision => {
        pool.query.mockResolvedValueOnce({ rowCount: 0 });
        await call("post", "/invitations/33/" + decision).expect(404);
        expect(pool.query.mock.calls[0][1]).toEqual(["33", 2]);
    });

    it("consumes the invitation and grants the stored role in one query", async () => {
        pool.query.mockResolvedValueOnce({ rowCount: 1 });
        await call("post", "/invitations/33/accept").send({ userId: 1, role: "admin" }).expect(204);
        expect(pool.query).toHaveBeenCalledTimes(1);
        expect(pool.query).toHaveBeenCalledWith(expect.stringContaining("INSERT INTO task_shares"), ["33", 2]);
        expect(pool.query.mock.calls[0][0]).toContain("SELECT task_id, user_id, role FROM accepted");
    });

    it("declines without creating membership", async () => {
        pool.query.mockResolvedValueOnce({ rowCount: 1 });
        await call("post", "/invitations/33/decline").expect(204);
        expect(pool.query).toHaveBeenCalledTimes(1);
        expect(pool.query.mock.calls[0][0]).not.toContain("task_shares");
    });

    it("reports database failures on GET /invitations without leaking details", async () => {
        jest.spyOn(console, "error").mockImplementation(() => {});
        pool.query.mockRejectedValueOnce(new Error("internal detail"));
        const response = await call("get", "/invitations").expect(500);
        expect(response.text).not.toContain("internal detail");
    });

    it("reports database failures without leaking details", async () => {
        jest.spyOn(console, "error").mockImplementation(() => {});
        pool.query.mockRejectedValueOnce(new Error("internal detail"));
        const response = await call("post", "/invitations/33/accept").expect(500);
        expect(response.text).not.toContain("internal detail");
    });
});

describe("Membership lifecycle", () => {
    it("does not replace an existing invitation or membership", async () => {
        access("admin");
        pool.query.mockResolvedValueOnce({ rows: [{ id: 3, username: "Sam", email: "sam@example.test" }] })
            .mockResolvedValueOnce({ rows: [] });
        await call("post", "/tasks/8/shares").send({ userId: 3, role: "editor" }).expect(409);
        const [sql, args] = pool.query.mock.calls[2];
        expect(args.map(String)).toEqual(["8", "3", "editor", "2"]);
        expect(sql).toContain("INSERT INTO task_invitations");
        expect(sql).not.toContain("INSERT INTO task_shares");
    });

    it.each(["subscriber", "editor"])("allows %s to leave only their own membership", async role => {
        access(role);
        pool.query.mockResolvedValueOnce({ rowCount: 1 });
        await call("delete", "/tasks/8/membership").send({ userId: 3 }).expect(204);
        expect(pool.query.mock.calls[1][1]).toEqual([8, 2]);
        expect(pool.query.mock.calls[1][0]).toContain("DELETE FROM task_shares");
    });

    it("does not report success when an editor loses access before the write", async () => {
        access("editor");
        pool.query.mockResolvedValueOnce({ rows: [] });
        await call("patch", "/tasks/8").send({ status: "done" }).expect(403);
        expect(pool.query.mock.calls[1][1]).toEqual(["done", 8, 2]);
    });

    it("refuses the leave endpoint for an admin", async () => {
        access("admin");
        await call("delete", "/tasks/8/membership").expect(403);
        expect(pool.query).toHaveBeenCalledTimes(1);
    });

    it.each(["patch", "delete"])("prevents self management through %s", async method => {
        access("admin");
        await call(method, "/tasks/8/shares/2").send({ role: "subscriber" }).expect(400);
        expect(pool.query).toHaveBeenCalledTimes(1);
    });

    it("lets admins cancel a pending invitation by ID", async () => {
        access("admin");
        pool.query.mockResolvedValueOnce({ rowCount: 1 });
        await call("delete", "/tasks/8/invitations/33").expect(204);
        expect(pool.query.mock.calls[1][0]).toContain("DELETE FROM task_invitations");
        expect(pool.query.mock.calls[1][1].map(String)).toEqual(["8", "33"]);
    });

    it("prevents cancellation by an editor", async () => {
        access("editor");
        await call("delete", "/tasks/8/invitations/33").expect(403);
        expect(pool.query).toHaveBeenCalledTimes(1);
    });

    it("returns 400 for an invalid invitation ID and 404 when task or invitation is unavailable", async () => {
        access("admin");
        await call("delete", "/tasks/8/invitations/abc").expect(400);

        pool.query.mockResolvedValueOnce({ rows: [] });
        await call("delete", "/tasks/8/invitations/33").expect(404);

        access("admin");
        pool.query.mockResolvedValueOnce({ rowCount: 0 });
        await call("delete", "/tasks/8/invitations/33").expect(404);
    });

    it("returns 500 when cancelling an invitation hits a database error", async () => {
        jest.spyOn(console, "error").mockImplementation(() => {});
        pool.query.mockRejectedValueOnce(new Error("db down"));
        await call("delete", "/tasks/8/invitations/33").expect(500);
    });

    it("returns 404 when leaving a task whose membership is unavailable", async () => {
        access("subscriber");
        pool.query.mockResolvedValueOnce({ rowCount: 0 });
        await call("delete", "/tasks/8/membership").expect(404);
    });

    it("returns 500 when leaving a task hits a database error", async () => {
        jest.spyOn(console, "error").mockImplementation(() => {});
        pool.query.mockRejectedValueOnce(new Error("db down"));
        await call("delete", "/tasks/8/membership").expect(500);
    });
});
