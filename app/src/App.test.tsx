import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { clarityInit } = vi.hoisted(() => ({
    clarityInit: vi.fn(),
}));

vi.mock("@microsoft/clarity", () => ({
    default: {
        init: clarityInit,
    },
}));

import App from "./App";
import {
    getCurrentUser,
    login,
    register,
    type LoginResponse,
    type User,
} from "./api";

vi.mock("./api", () => ({
    login: vi.fn(),
    register: vi.fn(),
    getCurrentUser: vi.fn(),
    getInvitations: vi.fn(async () => []),
}));

vi.mock("./pages/List.tsx", () => ({
    List: () => <div data-testid="list-page">Tasks List Page</div>,
}));

vi.mock("./pages/Calendar.tsx", () => ({
    Calendar: () => <div data-testid="calendar-page">Calendar Page</div>,
}));

vi.mock("./pages/About.tsx", () => ({
    About: () => <div data-testid="about-page">About Page</div>,
}));

const mockedLogin = vi.mocked(login);
const mockedRegister = vi.mocked(register);
const mockedGetCurrentUser = vi.mocked(getCurrentUser);

describe("App authentication flow", () => {
    const mockUser: User = {
        id: 1,
        username: "alice",
        email: "alice@example.com",
        created_at: "2026-01-01T00:00:00.000Z",
    };

    beforeEach(() => {
        sessionStorage.clear();
        window.history.pushState({}, "", "/");
        mockedLogin.mockReset();
        mockedRegister.mockReset();
        mockedGetCurrentUser.mockReset();
        clarityInit.mockReset();
    });

    it("redirects unauthenticated user from / to /login", () => {
        render(<App />);

        expect(window.location.pathname).toBe("/login");
        expect(
            screen.getByRole("heading", { name: /welcome back!/i })
        ).toBeInTheDocument();
        expect(
            screen.queryByRole("button", { name: /logout/i })
        ).not.toBeInTheDocument();
    });

    it("logs in user, persists token, navigates to /, and supports logout", async () => {
        const user = userEvent.setup();
        const response: LoginResponse = {
            token: "jwt-session-token",
            user: mockUser,
        };
        mockedLogin.mockResolvedValueOnce(response);

        render(<App />);

        await user.type(
            screen.getByLabelText(/email address/i),
            "alice@example.com"
        );
        await user.type(screen.getByLabelText(/^password/i), "secret123");
        await user.click(screen.getByRole("button", { name: /sign in/i }));

        await waitFor(() => {
            expect(sessionStorage.getItem("token")).toBe("jwt-session-token");
            expect(window.location.pathname).toBe("/");
            expect(screen.getByTestId("list-page")).toBeInTheDocument();
            expect(screen.getByText("alice")).toBeInTheDocument();
        });

        await user.click(screen.getByRole("button", { name: /logout/i }));

        await waitFor(() => {
            expect(sessionStorage.getItem("token")).toBeNull();
            expect(window.location.pathname).toBe("/login");
            expect(
                screen.getByRole("heading", { name: /welcome back!/i })
            ).toBeInTheDocument();
        });
    });

    it("validates existing sessionStorage token on mount and logs out on auth:expired", async () => {
        sessionStorage.setItem("token", "existing-jwt");

        let resolveUser!: (user: User) => void;
        mockedGetCurrentUser.mockImplementationOnce(
            () =>
                new Promise<User>((resolve) => {
                    resolveUser = resolve;
                })
        );

        render(<App />);

        expect(screen.getByRole("progressbar")).toBeInTheDocument();

        resolveUser(mockUser);

        await waitFor(() => {
            expect(screen.getByTestId("list-page")).toBeInTheDocument();
            expect(screen.getByText("alice")).toBeInTheDocument();
        });

        act(() => {
            sessionStorage.removeItem("token");
            window.dispatchEvent(new Event("auth:expired"));
        });

        await waitFor(() => {
            expect(window.location.pathname).toBe("/login");
            expect(
                screen.getByRole("heading", { name: /welcome back!/i })
            ).toBeInTheDocument();
        });
    });

    it("navigates to /register, registers user, persists token, and redirects to /", async () => {
        const user = userEvent.setup();
        const response: LoginResponse = {
            token: "jwt-registered-token",
            user: mockUser,
        };
        mockedRegister.mockResolvedValueOnce(response);

        render(<App />);

        await user.click(screen.getByRole("link", { name: /sign up/i }));

        expect(window.location.pathname).toBe("/register");
        expect(
            screen.getByRole("heading", { name: /create an account/i })
        ).toBeInTheDocument();

        fireEvent.change(screen.getByLabelText(/username/i), {
            target: { value: "alice" },
        });
        fireEvent.change(screen.getByLabelText(/email address/i), {
            target: { value: "alice@example.com" },
        });
        fireEvent.change(screen.getByLabelText(/^password/i), {
            target: { value: "ValidPass1!" },
        });
        fireEvent.change(screen.getByLabelText(/^confirm password/i), {
            target: { value: "ValidPass1!" },
        });
        await user.click(
            screen.getByRole("button", { name: /create account/i })
        );

        await waitFor(() => {
            expect(mockedRegister).toHaveBeenCalledWith(
                "alice",
                "alice@example.com",
                "ValidPass1!"
            );
            expect(sessionStorage.getItem("token")).toBe(
                "jwt-registered-token"
            );
            expect(window.location.pathname).toBe("/");
            expect(screen.getByTestId("list-page")).toBeInTheDocument();
            expect(screen.getByText("alice")).toBeInTheDocument();
        });
    });

    it("ignores late getCurrentUser resolution after unmount", async () => {
        sessionStorage.setItem("token", "existing-jwt");

        let resolveUser!: (user: User) => void;
        mockedGetCurrentUser.mockImplementationOnce(
            () =>
                new Promise<User>((resolve) => {
                    resolveUser = resolve;
                })
        );

        const { unmount } = render(<App />);
        unmount();

        await act(async () => {
            resolveUser(mockUser);
        });

        expect(mockedGetCurrentUser).toHaveBeenCalledTimes(1);
    });

    it("initializes Clarity analytics in production mode", async () => {
        vi.resetModules();
        vi.stubEnv("PROD", true);

        try {
            await import("./App");
            expect(clarityInit).toHaveBeenCalledWith("urha54l92k");
        } finally {
            vi.unstubAllEnvs();
            vi.resetModules();
        }
    });
});
