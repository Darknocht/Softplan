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
import { getCurrentUser, login, register } from "../api.ts";
import type { LoginResponse, User } from "../api.ts";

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
});
