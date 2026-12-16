import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AxiosError, type InternalAxiosRequestConfig } from "axios";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { register, type LoginResponse } from "../api.ts";
import { Register } from "../pages/Register.tsx";

vi.mock("../api", () => ({
    register: vi.fn(),
}));

const mockedRegister = vi.mocked(register);

function renderRegister(onLogin = vi.fn()) {
    render(
        <MemoryRouter>
            <Register onLogin={onLogin} />
        </MemoryRouter>
    );

    return { onLogin };
}

function createAxiosError(status?: number, data: unknown = {}): AxiosError {
    const config = { headers: {} } as InternalAxiosRequestConfig;

    return new AxiosError(
        "Request failed",
        status ? "ERR_BAD_REQUEST" : "ERR_NETWORK",
        config,
        undefined,
        status
            ? {
                  data,
                  status,
                  statusText: "Error",
                  headers: {},
                  config,
              }
            : undefined
    );
}

describe("Register UI", () => {
    beforeEach(() => {
        mockedRegister.mockReset();
    });

    it("renders registration fields, password rules, and sign-in link", () => {
        renderRegister();

        expect(
            screen.getByRole("heading", { name: /create an account/i })
        ).toBeInTheDocument();
        expect(screen.getByLabelText(/username/i)).toBeInTheDocument();
        expect(screen.getByLabelText(/email address/i)).toBeInTheDocument();
        expect(screen.getByLabelText(/^password/i)).toHaveAttribute(
            "type",
            "password"
        );
        expect(screen.getByLabelText(/^confirm password/i)).toHaveAttribute(
            "type",
            "password"
        );
        expect(
            screen.getByText(/at least 8 characters/i)
        ).toBeInTheDocument();
        expect(
            screen.getByText(/at least one uppercase letter/i)
        ).toBeInTheDocument();
        expect(
            screen.getByText(/at least one lowercase letter/i)
        ).toBeInTheDocument();
        expect(screen.getByText(/at least one number/i)).toBeInTheDocument();
        expect(
            screen.getByText(/at least one special character/i)
        ).toBeInTheDocument();

        const signInLink = screen.getByRole("link", { name: /sign in/i });
        expect(signInLink).toHaveAttribute("href", "/login");
    });

    it("toggles visibility for both password and confirm password fields", async () => {
        const user = userEvent.setup();
        renderRegister();

        const passwordInput = screen.getByLabelText(/^password/i);
        const confirmInput = screen.getByLabelText(/^confirm password/i);

        await user.click(
            screen.getByRole("button", { name: "Show password" })
        );
        expect(passwordInput).toHaveAttribute("type", "text");
        expect(confirmInput).toHaveAttribute("type", "password");

        await user.click(
            screen.getByRole("button", { name: "Hide password" })
        );
        expect(passwordInput).toHaveAttribute("type", "password");

        await user.click(
            screen.getByRole("button", { name: "Show password confirmation" })
        );
        expect(confirmInput).toHaveAttribute("type", "text");

        await user.click(
            screen.getByRole("button", { name: "Hide password confirmation" })
        );
        expect(confirmInput).toHaveAttribute("type", "password");
    });

    it("shows password confirmation message once all password rules are met", async () => {
        const user = userEvent.setup();
        renderRegister();

        const passwordInput = screen.getByLabelText(/^password/i);

        await user.type(passwordInput, "weak");
        expect(
            screen.queryByText(/all password requirements met\./i)
        ).not.toBeInTheDocument();

        await user.clear(passwordInput);
        await user.type(passwordInput, "ValidPass1!");
        expect(
            screen.getByText(/all password requirements met\./i)
        ).toBeInTheDocument();
    });

    it("validates username length and '@' restriction before calling register", async () => {
        const user = userEvent.setup();
        renderRegister();

        await user.type(screen.getByLabelText(/username/i), "a");
        await user.type(
            screen.getByLabelText(/email address/i),
            "alice@example.com"
        );
        await user.type(screen.getByLabelText(/^password/i), "ValidPass1!");
        await user.type(
            screen.getByLabelText(/^confirm password/i),
            "ValidPass1!"
        );
        await user.click(
            screen.getByRole("button", { name: /create account/i })
        );

        expect(await screen.findByRole("alert")).toHaveTextContent(
            "Username must be between 2 and 50 characters and cannot contain '@'."
        );
        expect(mockedRegister).not.toHaveBeenCalled();

        await user.clear(screen.getByLabelText(/username/i));
        await user.type(screen.getByLabelText(/username/i), "alice@test");
        await user.click(
            screen.getByRole("button", { name: /create account/i })
        );

        expect(await screen.findByRole("alert")).toHaveTextContent(
            "Username must be between 2 and 50 characters and cannot contain '@'."
        );
        expect(mockedRegister).not.toHaveBeenCalled();
    });

    it("validates password requirements and confirmation match before calling register", async () => {
        const user = userEvent.setup();
        renderRegister();

        await user.type(screen.getByLabelText(/username/i), "alice");
        await user.type(
            screen.getByLabelText(/email address/i),
            "alice@example.com"
        );
        await user.type(screen.getByLabelText(/^password/i), "weak");
        await user.type(screen.getByLabelText(/^confirm password/i), "weak");
        await user.click(
            screen.getByRole("button", { name: /create account/i })
        );

        expect(await screen.findByRole("alert")).toHaveTextContent(
            "Password does not meet the requirements."
        );
        expect(mockedRegister).not.toHaveBeenCalled();

        await user.clear(screen.getByLabelText(/^password/i));
        await user.clear(screen.getByLabelText(/^confirm password/i));
        await user.type(screen.getByLabelText(/^password/i), "ValidPass1!");
        await user.type(
            screen.getByLabelText(/^confirm password/i),
            "Different1!"
        );
        await user.click(
            screen.getByRole("button", { name: /create account/i })
        );

        expect(await screen.findByRole("alert")).toHaveTextContent(
            "Passwords do not match."
        );
        expect(mockedRegister).not.toHaveBeenCalled();
    });

    it("submits trimmed username and email and calls onLogin on success", async () => {
        const user = userEvent.setup();
        const response: LoginResponse = {
            token: "jwt-register-abc",
            user: {
                id: 2,
                username: "alice",
                email: "alice@example.com",
                created_at: "2026-01-01T00:00:00.000Z",
            },
        };
        mockedRegister.mockResolvedValueOnce(response);

        const { onLogin } = renderRegister();

        await user.type(screen.getByLabelText(/username/i), "  alice  ");
        await user.type(
            screen.getByLabelText(/email address/i),
            "  alice@example.com  "
        );
        await user.type(screen.getByLabelText(/^password/i), "ValidPass1!");
        await user.type(
            screen.getByLabelText(/^confirm password/i),
            "ValidPass1!"
        );
        await user.click(
            screen.getByRole("button", { name: /create account/i })
        );

        await waitFor(() => {
            expect(mockedRegister).toHaveBeenCalledWith(
                "alice",
                "alice@example.com",
                "ValidPass1!"
            );
            expect(onLogin).toHaveBeenCalledWith(
                response.token,
                response.user
            );
        });
    });

    it("disables fields and shows loading indicator while request is pending", async () => {
        const user = userEvent.setup();
        let resolveRegister!: (value: LoginResponse) => void;

        mockedRegister.mockImplementationOnce(
            () =>
                new Promise<LoginResponse>((resolve) => {
                    resolveRegister = resolve;
                })
        );

        const { onLogin } = renderRegister();

        await user.type(screen.getByLabelText(/username/i), "alice");
        await user.type(
            screen.getByLabelText(/email address/i),
            "alice@example.com"
        );
        await user.type(screen.getByLabelText(/^password/i), "ValidPass1!");
        await user.type(
            screen.getByLabelText(/^confirm password/i),
            "ValidPass1!"
        );

        const submitButton = screen.getByRole("button", {
            name: /create account/i,
        });
        await user.click(submitButton);

        expect(screen.getByLabelText(/username/i)).toBeDisabled();
        expect(screen.getByLabelText(/email address/i)).toBeDisabled();
        expect(screen.getByLabelText(/^password/i)).toBeDisabled();
        expect(screen.getByLabelText(/^confirm password/i)).toBeDisabled();
        expect(submitButton).toBeDisabled();
        expect(screen.getByRole("progressbar")).toBeInTheDocument();

        resolveRegister({
            token: "jwt-register-abc",
            user: {
                id: 2,
                username: "alice",
                email: "alice@example.com",
                created_at: "2026-01-01T00:00:00.000Z",
            },
        });

        await waitFor(() => {
            expect(onLogin).toHaveBeenCalledTimes(1);
            expect(screen.getByLabelText(/username/i)).toBeEnabled();
        });
    });

    it.each([
        {
            name: "409 conflict with backend message",
            error: createAxiosError(409, { error: "Email already exists." }),
            expectedMessage: "Email already exists.",
        },
        {
            name: "409 conflict fallback",
            error: createAxiosError(409),
            expectedMessage: "Email or username already in use.",
        },
        {
            name: "400 bad request with backend message",
            error: createAxiosError(400, { error: "Invalid email format." }),
            expectedMessage: "Invalid email format.",
        },
        {
            name: "400 bad request fallback",
            error: createAxiosError(400),
            expectedMessage: "Please check your input.",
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
            mockedRegister.mockRejectedValueOnce(error);

            const { onLogin } = renderRegister();

            await user.type(screen.getByLabelText(/username/i), "alice");
            await user.type(
                screen.getByLabelText(/email address/i),
                "alice@example.com"
            );
            await user.type(
                screen.getByLabelText(/^password/i),
                "ValidPass1!"
            );
            await user.type(
                screen.getByLabelText(/^confirm password/i),
                "ValidPass1!"
            );
            await user.click(
                screen.getByRole("button", { name: /create account/i })
            );

            const alert = await screen.findByRole("alert");
            expect(alert).toHaveTextContent(expectedMessage);
            expect(onLogin).not.toHaveBeenCalled();
        }
    );
});
