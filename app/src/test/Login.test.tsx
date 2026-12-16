import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AxiosError, type InternalAxiosRequestConfig } from "axios";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { login, type LoginResponse } from "../api.ts";
import { Login } from "../pages/Login.tsx";

vi.mock("../api", () => ({
    login: vi.fn(),
}));

const mockedLogin = vi.mocked(login);

function renderLogin(onLogin = vi.fn()) {
    render(
        <MemoryRouter>
            <Login onLogin={onLogin} />
        </MemoryRouter>
    );

    return { onLogin };
}

function createAxiosError(status?: number): AxiosError {
    const config = { headers: {} } as InternalAxiosRequestConfig;

    return new AxiosError(
        "Request failed",
        status ? "ERR_BAD_REQUEST" : "ERR_NETWORK",
        config,
        undefined,
        status
            ? {
                  data: {},
                  status,
                  statusText: "Error",
                  headers: {},
                  config,
              }
            : undefined
    );
}

describe("Login UI", () => {
    beforeEach(() => {
        mockedLogin.mockReset();
    });

    it("renders the login form, fields, and sign-up link", () => {
        renderLogin();

        expect(
            screen.getByRole("heading", { name: /welcome back!/i })
        ).toBeInTheDocument();
        expect(screen.getByLabelText(/email address/i)).toBeInTheDocument();
        expect(screen.getByLabelText(/^password/i)).toHaveAttribute(
            "type",
            "password"
        );
        expect(
            screen.getByRole("button", { name: /sign in/i })
        ).toBeInTheDocument();

        const signUpLink = screen.getByRole("link", { name: /sign up/i });
        expect(signUpLink).toHaveAttribute("href", "/register");
    });

    it("toggles password visibility when clicking the eye icon button", async () => {
        const user = userEvent.setup();
        renderLogin();

        const passwordInput = screen.getByLabelText(/^password/i);
        expect(passwordInput).toHaveAttribute("type", "password");

        await user.click(
            screen.getByRole("button", { name: /show password/i })
        );
        expect(passwordInput).toHaveAttribute("type", "text");

        await user.click(
            screen.getByRole("button", { name: /hide password/i })
        );
        expect(passwordInput).toHaveAttribute("type", "password");
    });

    it("submits trimmed email and password and calls onLogin on success", async () => {
        const user = userEvent.setup();
        const response: LoginResponse = {
            token: "jwt-token-abc",
            user: {
                id: 1,
                username: "alice",
                email: "alice@example.com",
                created_at: "2026-01-01T00:00:00.000Z",
            },
        };
        mockedLogin.mockResolvedValueOnce(response);

        const { onLogin } = renderLogin();

        await user.type(
            screen.getByLabelText(/email address/i),
            "  alice@example.com  "
        );
        await user.type(screen.getByLabelText(/^password/i), "mySecret123");
        await user.click(screen.getByRole("button", { name: /sign in/i }));

        await waitFor(() => {
            expect(mockedLogin).toHaveBeenCalledWith(
                "alice@example.com",
                "mySecret123"
            );
            expect(onLogin).toHaveBeenCalledWith(
                response.token,
                response.user
            );
        });
    });

    it("disables inputs and shows loading indicator while request is pending", async () => {
        const user = userEvent.setup();
        let resolveLogin!: (value: LoginResponse) => void;

        mockedLogin.mockImplementationOnce(
            () =>
                new Promise<LoginResponse>((resolve) => {
                    resolveLogin = resolve;
                })
        );

        const { onLogin } = renderLogin();

        await user.type(
            screen.getByLabelText(/email address/i),
            "alice@example.com"
        );
        await user.type(screen.getByLabelText(/^password/i), "mySecret123");

        const submitButton = screen.getByRole("button", { name: /sign in/i });
        await user.click(submitButton);

        expect(screen.getByLabelText(/email address/i)).toBeDisabled();
        expect(screen.getByLabelText(/^password/i)).toBeDisabled();
        expect(submitButton).toBeDisabled();
        expect(screen.getByRole("progressbar")).toBeInTheDocument();

        fireEvent.submit(submitButton.closest("form")!);
        expect(mockedLogin).toHaveBeenCalledTimes(1);

        resolveLogin({
            token: "jwt-token-abc",
            user: {
                id: 1,
                username: "alice",
                email: "alice@example.com",
                created_at: "2026-01-01T00:00:00.000Z",
            },
        });

        await waitFor(() => {
            expect(onLogin).toHaveBeenCalledTimes(1);
            expect(screen.getByLabelText(/email address/i)).toBeEnabled();
        });
    });

    it.each([
        {
            name: "401 unauthorized",
            error: createAxiosError(401),
            expectedMessage: "Invalid email or password.",
        },
        {
            name: "400 bad request",
            error: createAxiosError(400),
            expectedMessage: "Please enter a valid email and password.",
        },
        {
            name: "network error (no response)",
            error: createAxiosError(undefined),
            expectedMessage: "Unable to connect to the server.",
        },
        {
            name: "500 server error",
            error: createAxiosError(500),
            expectedMessage: "Something went wrong. Please try again.",
        },
        {
            name: "unexpected non-Axios error",
            error: new Error("Boom"),
            expectedMessage: "An unexpected error occurred.",
        },
    ])(
        "displays appropriate error message on $name",
        async ({ error, expectedMessage }) => {
            const user = userEvent.setup();
            mockedLogin.mockRejectedValueOnce(error);

            const { onLogin } = renderLogin();

            await user.type(
                screen.getByLabelText(/email address/i),
                "alice@example.com"
            );
            await user.type(screen.getByLabelText(/^password/i), "wrongpass");
            await user.click(screen.getByRole("button", { name: /sign in/i }));

            const alert = await screen.findByRole("alert");
            expect(alert).toHaveTextContent(expectedMessage);
            expect(onLogin).not.toHaveBeenCalled();
        }
    );

    it("clears previous error message when submitting again", async () => {
        const user = userEvent.setup();
        mockedLogin
            .mockRejectedValueOnce(createAxiosError(401))
            .mockResolvedValueOnce({
                token: "jwt-ok",
                user: {
                    id: 1,
                    username: "alice",
                    email: "alice@example.com",
                    created_at: "2026-01-01T00:00:00.000Z",
                },
            });

        const { onLogin } = renderLogin();

        await user.type(
            screen.getByLabelText(/email address/i),
            "alice@example.com"
        );
        await user.type(screen.getByLabelText(/^password/i), "wrong");
        await user.click(screen.getByRole("button", { name: /sign in/i }));

        expect(await screen.findByRole("alert")).toHaveTextContent(
            "Invalid email or password."
        );

        await user.click(screen.getByRole("button", { name: /sign in/i }));

        await waitFor(() => {
            expect(screen.queryByRole("alert")).not.toBeInTheDocument();
            expect(onLogin).toHaveBeenCalledTimes(1);
        });
    });
});
