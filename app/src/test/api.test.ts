import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AxiosAdapter, AxiosResponse, InternalAxiosRequestConfig } from "axios";

const { mockAdapter } = vi.hoisted(() => ({
    mockAdapter: vi.fn<AxiosAdapter>(),
}));

vi.mock("axios", async (importOriginal) => {
    const actual = await importOriginal<typeof import("axios")>();
    const originalCreate = actual.default.create.bind(actual.default);

    actual.default.create = (config) =>
        originalCreate({
            ...config,
            adapter: mockAdapter,
        });

    return actual;
});

import axios, { AxiosError } from "axios";
import {
    answerInvitation, cancelInvitation, getInvitations, leaveTask, removeMember, updateShareRole,
    createTask,
    deleteTask,
    getCurrentUser,
    getTasks,
    getTaskShares,
    searchUsers,
    shareTask,
    login,
    register,
    updateTaskStatus,
} from "../api.ts";
import type { LoginResponse, User } from "../api.ts";
import dayjs from "dayjs";

function makeResponse<T>(
    config: InternalAxiosRequestConfig,
    data: T,
    status = 200
): AxiosResponse<T> {
    return {
        data,
        status,
        statusText: "OK",
        headers: {},
        config,
    };
}

function makeAxiosError(
    config: InternalAxiosRequestConfig,
    status?: number,
    message = "Request failed"
): AxiosError {
    const response = status
        ? {
              data: { message },
              status,
              statusText: "Error",
              headers: {},
              config,
          }
        : undefined;

    return new AxiosError(
        message,
        status ? "ERR_BAD_REQUEST" : "ERR_NETWORK",
        config,
        undefined,
        response
    );
}

describe("api auth & login", () => {
    const mockUser: User = {
        id: 1,
        username: "alice",
        email: "alice@example.com",
        created_at: "2026-01-01T00:00:00.000Z",
    };

    beforeEach(() => {
        sessionStorage.clear();
        mockAdapter.mockReset();
    });

    it("sends credentials to POST auth/login and returns token and user", async () => {
        const expected: LoginResponse = {
            token: "jwt-token-123",
            user: mockUser,
        };

        mockAdapter.mockImplementation(async (config) =>
            makeResponse(config, expected)
        );

        const result = await login("alice@example.com", "secret123");

        expect(result).toEqual(expected);
        expect(mockAdapter).toHaveBeenCalledTimes(1);

        const requestConfig = mockAdapter.mock.calls[0][0];
        expect(requestConfig.method).toBe("post");
        expect(requestConfig.url).toBe("auth/login");
        expect(requestConfig.baseURL).toBe("http://localhost:3000");
        expect(JSON.parse(requestConfig.data as string)).toEqual({
            email: "alice@example.com",
            password: "secret123",
        });
    });

    it("attaches Bearer token from sessionStorage on outgoing requests", async () => {
        sessionStorage.setItem("token", "stored-jwt");
        mockAdapter.mockImplementation(async (config) =>
            makeResponse(config, mockUser)
        );

        const user = await getCurrentUser();

        expect(user).toEqual(mockUser);
        const requestConfig = mockAdapter.mock.calls[0][0];
        expect(requestConfig.headers.Authorization).toBe("Bearer stored-jwt");
    });

    it("omits Authorization header when no token is in sessionStorage", async () => {
        mockAdapter.mockImplementation(async (config) =>
            makeResponse(config, { token: "new-jwt", user: mockUser })
        );

        await login("alice@example.com", "secret123");

        const requestConfig = mockAdapter.mock.calls[0][0];
        expect(requestConfig.headers.Authorization).toBeUndefined();
    });

    it("does not clear token or dispatch auth:expired when auth/login returns 401", async () => {
        sessionStorage.setItem("token", "existing-jwt");
        const expiredListener = vi.fn();
        window.addEventListener("auth:expired", expiredListener);

        mockAdapter.mockImplementation(async (config) => {
            throw makeAxiosError(config, 401, "Invalid credentials");
        });

        try {
            await expect(
                login("alice@example.com", "wrong-password")
            ).rejects.toSatisfy((err: unknown) => axios.isAxiosError(err));

            expect(sessionStorage.getItem("token")).toBe("existing-jwt");
            expect(expiredListener).not.toHaveBeenCalled();
        } finally {
            window.removeEventListener("auth:expired", expiredListener);
        }
    });

    it("clears token and dispatches auth:expired when an authenticated request returns 401", async () => {
        sessionStorage.setItem("token", "expired-jwt");
        const expiredListener = vi.fn();
        window.addEventListener("auth:expired", expiredListener);

        mockAdapter.mockImplementation(async (config) => {
            throw makeAxiosError(config, 401, "Token expired");
        });

        try {
            await expect(getCurrentUser()).rejects.toSatisfy((err: unknown) =>
                axios.isAxiosError(err)
            );

            expect(sessionStorage.getItem("token")).toBeNull();
            expect(expiredListener).toHaveBeenCalledTimes(1);
        } finally {
            window.removeEventListener("auth:expired", expiredListener);
        }
    });

    it("keeps token on non-401 server errors", async () => {
        sessionStorage.setItem("token", "valid-jwt");
        const expiredListener = vi.fn();
        window.addEventListener("auth:expired", expiredListener);

        mockAdapter.mockImplementation(async (config) => {
            throw makeAxiosError(config, 500, "Server error");
        });

        try {
            await expect(getCurrentUser()).rejects.toSatisfy((err: unknown) =>
                axios.isAxiosError(err)
            );

            expect(sessionStorage.getItem("token")).toBe("valid-jwt");
            expect(expiredListener).not.toHaveBeenCalled();
        } finally {
            window.removeEventListener("auth:expired", expiredListener);
        }
    });

    it("sends registration payload to POST auth/register and returns token and user", async () => {
        const expected: LoginResponse = {
            token: "jwt-register-123",
            user: mockUser,
        };

        mockAdapter.mockImplementation(async (config) =>
            makeResponse(config, expected, 201)
        );

        const result = await register(
            "alice",
            "alice@example.com",
            "Secret123!"
        );

        expect(result).toEqual(expected);
        expect(mockAdapter).toHaveBeenCalledTimes(1);

        const requestConfig = mockAdapter.mock.calls[0][0];
        expect(requestConfig.method).toBe("post");
        expect(requestConfig.url).toBe("auth/register");
        expect(requestConfig.baseURL).toBe("http://localhost:3000");
        expect(requestConfig.headers.Authorization).toBeUndefined();
        expect(JSON.parse(requestConfig.data as string)).toEqual({
            username: "alice",
            email: "alice@example.com",
            password: "Secret123!",
        });
    });

    it("rejects with AxiosError on register 409 conflict without dispatching auth:expired", async () => {
        const expiredListener = vi.fn();
        window.addEventListener("auth:expired", expiredListener);

        mockAdapter.mockImplementation(async (config) => {
            throw makeAxiosError(config, 409, "Email already in use");
        });

        try {
            await expect(
                register("alice", "alice@example.com", "Secret123!")
            ).rejects.toSatisfy((err: unknown) => axios.isAxiosError(err));

            expect(sessionStorage.getItem("token")).toBeNull();
            expect(expiredListener).not.toHaveBeenCalled();
        } finally {
            window.removeEventListener("auth:expired", expiredListener);
        }
    });

    it("uses VITE_API_URL when hostname is not localhost", async () => {
        vi.resetModules();
        vi.stubEnv("VITE_API_URL", "https://api.planbox.example");
        vi.stubGlobal("location", {
            ...window.location,
            hostname: "planbox.example",
        });

        try {
            mockAdapter.mockImplementation(async (config) =>
                makeResponse(config, [])
            );
            const remoteApi = await import("../api.ts");
            await remoteApi.getTasks();

            const requestConfig = mockAdapter.mock.calls[0][0];
            expect(requestConfig.baseURL).toBe("https://api.planbox.example");
        } finally {
            vi.unstubAllGlobals();
            vi.unstubAllEnvs();
            vi.resetModules();
        }
    });
});

describe("api tasks", () => {
    beforeEach(() => {
        sessionStorage.clear();
        mockAdapter.mockReset();
    });

    it("fetches tasks via GET tasks and parses date and time fields", async () => {
        mockAdapter.mockImplementation(async (config) =>
            makeResponse(config, [
                {
                    id: 1,
                    title: "Task with schedule",
                    description: "Details",
                    status: "todo",
                    date: "2026-12-20",
                    time: "14:30:00",
                },
                {
                    id: 2,
                    title: "Task without schedule",
                    description: "",
                    status: "done",
                    date: null,
                    time: null,
                },
            ])
        );

        const tasks = await getTasks();

        expect(mockAdapter).toHaveBeenCalledTimes(1);
        expect(mockAdapter.mock.calls[0][0].method).toBe("get");
        expect(mockAdapter.mock.calls[0][0].url).toBe("tasks");

        expect(tasks).toHaveLength(2);
        expect(tasks[0].date?.format("YYYY-MM-DD")).toBe("2026-12-20");
        expect(tasks[0].time?.format("HH:mm")).toBe("14:30");
        expect(tasks[1].date).toBeNull();
        expect(tasks[1].time).toBeNull();
    });

    it("creates a task via POST tasks with formatted and null date/time", async () => {
        mockAdapter
            .mockImplementationOnce(async (config) =>
                makeResponse(
                    config,
                    {
                        id: 10,
                        title: "Scheduled",
                        description: "With date",
                        status: "todo",
                        date: "2026-12-21",
                        time: "09:15",
                    },
                    201
                )
            )
            .mockImplementationOnce(async (config) =>
                makeResponse(
                    config,
                    {
                        id: 11,
                        title: "Unscheduled",
                        description: "No date",
                        status: "in-progress",
                        date: null,
                        time: null,
                    },
                    201
                )
            );

        const createdWithSchedule = await createTask({
            title: "Scheduled",
            description: "With date",
            status: "todo",
            date: dayjs("2026-12-21"),
            time: dayjs("2026-12-21T09:15:00"),
        });

        const firstReq = mockAdapter.mock.calls[0][0];
        expect(firstReq.method).toBe("post");
        expect(firstReq.url).toBe("tasks");
        expect(JSON.parse(firstReq.data as string)).toEqual({
            title: "Scheduled",
            description: "With date",
            status: "todo",
            date: "2026-12-21",
            time: "09:15",
        });
        expect(createdWithSchedule.date?.format("YYYY-MM-DD")).toBe(
            "2026-12-21"
        );
        expect(createdWithSchedule.time?.format("HH:mm")).toBe("09:15");

        const createdWithoutSchedule = await createTask({
            title: "Unscheduled",
            description: "No date",
            status: "in-progress",
            date: null,
            time: null,
        });

        const secondReq = mockAdapter.mock.calls[1][0];
        expect(JSON.parse(secondReq.data as string)).toEqual({
            title: "Unscheduled",
            description: "No date",
            status: "in-progress",
            date: null,
            time: null,
        });
        expect(createdWithoutSchedule.date).toBeNull();
        expect(createdWithoutSchedule.time).toBeNull();
    });

    it("updates task status via PATCH tasks/:id with and without date/time", async () => {
        mockAdapter
            .mockImplementationOnce(async (config) =>
                makeResponse(config, {
                    id: 5,
                    title: "Task 5",
                    description: "Desc",
                    status: "done",
                    date: "2026-12-22",
                    time: "18:00",
                })
            )
            .mockImplementationOnce(async (config) =>
                makeResponse(config, {
                    id: 6,
                    title: "Task 6",
                    description: "Desc",
                    status: "in-progress",
                    date: null,
                    time: null,
                })
            );

        const updatedWithSchedule = await updateTaskStatus(5, "done");
        expect(mockAdapter.mock.calls[0][0].method).toBe("patch");
        expect(mockAdapter.mock.calls[0][0].url).toBe("tasks/5");
        expect(JSON.parse(mockAdapter.mock.calls[0][0].data as string)).toEqual({
            status: "done",
        });
        expect(updatedWithSchedule.date?.format("YYYY-MM-DD")).toBe(
            "2026-12-22"
        );
        expect(updatedWithSchedule.time?.format("HH:mm")).toBe("18:00");

        const updatedWithoutSchedule = await updateTaskStatus(6, "in-progress");
        expect(mockAdapter.mock.calls[1][0].url).toBe("tasks/6");
        expect(updatedWithoutSchedule.date).toBeNull();
        expect(updatedWithoutSchedule.time).toBeNull();
    });

    it("deletes a task via DELETE tasks/:id", async () => {
        mockAdapter.mockImplementation(async (config) =>
            makeResponse(config, undefined, 204)
        );

        await deleteTask(7);

        expect(mockAdapter).toHaveBeenCalledTimes(1);
        expect(mockAdapter.mock.calls[0][0].method).toBe("delete");
        expect(mockAdapter.mock.calls[0][0].url).toBe("tasks/7");
    });
});

describe("Issue 4 – sharing API", () => {
    beforeEach(() => {
        mockAdapter.mockReset();
        sessionStorage.setItem("token", "active-session");
    });

    it("sends the search term as q and the current session as a Bearer token", async () => {
        const users = [{ id: 5, username: "Sam", email: "sam@example.test" }];
        mockAdapter.mockImplementation(async config => makeResponse(config, users));
        expect(await searchUsers("Sam")).toEqual(users);
        const request = mockAdapter.mock.calls[0][0];
        expect(request).toMatchObject({ method: "get", url: "/users/search", params: { q: "Sam" } });
        expect(request.headers.Authorization).toBe("Bearer active-session");
    });

    it("uses the current task and session to load existing shares", async () => {
        mockAdapter.mockImplementation(async config => makeResponse(config, []));
        expect(await getTaskShares(42)).toEqual([]);
        const request = mockAdapter.mock.calls[0][0];
        expect(request).toMatchObject({ method: "get", url: "/tasks/42/shares" });
        expect(request.headers.Authorization).toBe("Bearer active-session");
    });

    it("posts only the selected user ID and role and accepts a string task ID", async () => {
        const member = { invitation_id: "9", user_id: "5", username: "Sam", email: "sam@example.test", role: "editor" };
        mockAdapter.mockImplementation(async config => makeResponse(config, member, 201));
        expect(await shareTask("42", member.user_id, "editor")).toEqual(member);
        const request = mockAdapter.mock.calls[0][0];
        expect(request).toMatchObject({ method: "post", url: "/tasks/42/shares" });
        expect(request.headers.Authorization).toBe("Bearer active-session");
        expect(JSON.parse(request.data as string)).toEqual({ userId: member.user_id, role: "editor" });
    });

    it("keeps the session when the server refuses a share with 403", async () => {
        mockAdapter.mockImplementation(async config => { throw makeAxiosError(config, 403); });
        await expect(shareTask(42, 5, "admin")).rejects.toMatchObject({
            response: { status: 403 },
        });
        expect(sessionStorage.getItem("token")).toBe("active-session");
    });

    it("uses the invitation ID for each decision and never supplies a role", async () => {
        mockAdapter.mockImplementation(async config => makeResponse(config, []));
        await getInvitations();
        await answerInvitation("7", "accept");
        await answerInvitation(8, "decline");
        expect(mockAdapter.mock.calls.map(([c]) => [c.method, c.url, c.data])).toEqual([
            ["get", "/invitations", undefined],
            ["post", "/invitations/7/accept", undefined],
            ["post", "/invitations/8/decline", undefined],
        ]);
    });

    it("distinguishes role, removal, cancellation and leaving without deleting the task", async () => {
        mockAdapter.mockImplementation(async config => makeResponse(config, {}));
        await updateShareRole(42, 5, "editor");
        await removeMember(42, 5);
        await cancelInvitation(42, 9);
        await leaveTask(42);
        expect(mockAdapter.mock.calls.map(([c]) => [c.method, c.url])).toEqual([
            ["patch", "/tasks/42/shares/5"],
            ["delete", "/tasks/42/shares/5"],
            ["delete", "/tasks/42/invitations/9"],
            ["delete", "/tasks/42/membership"],
        ]);
        expect(JSON.parse(mockAdapter.mock.calls[0][0].data as string)).toEqual({ role: "editor" });
    });
});
