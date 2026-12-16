import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { WelcomeScreen } from "../components/WelcomeScreen";

describe("WelcomeScreen", () => {
    beforeEach(() => {
        localStorage.clear();
    });

    it("opens automatically on first visit, blocks Escape close, and closes on Skip Tour", async () => {
        const user = userEvent.setup();
        render(<WelcomeScreen />);

        expect(
            screen.getByRole("heading", { name: /welcome to planbox!/i })
        ).toBeInTheDocument();
        expect(screen.getByText("Step 1 of 4")).toBeInTheDocument();

        await user.keyboard("{Escape}");
        expect(
            screen.getByRole("heading", { name: /welcome to planbox!/i })
        ).toBeInTheDocument();

        await user.click(screen.getByRole("button", { name: /skip tour/i }));

        await waitFor(() => {
            expect(
                screen.queryByRole("heading", { name: /welcome to planbox!/i })
            ).not.toBeInTheDocument();
        });
        expect(localStorage.getItem("planbox_welcome_shown")).toBe("true");
    });

    it("walks through all 4 steps and finishes with Let's Get Started!", async () => {
        const user = userEvent.setup();
        render(<WelcomeScreen />);

        expect(screen.getByText("Step 1 of 4")).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: /next/i }));

        expect(
            screen.getByRole("heading", {
                name: /step 1: managing your tasks/i,
            })
        ).toBeInTheDocument();
        expect(screen.getByText("Step 2 of 4")).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: /next/i }));

        expect(
            screen.getByRole("heading", {
                name: /step 2: stay organized with dates/i,
            })
        ).toBeInTheDocument();
        expect(screen.getByText("Step 3 of 4")).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: /next/i }));

        expect(
            screen.getByRole("heading", { name: /you're all set!/i })
        ).toBeInTheDocument();
        expect(screen.getByText("Step 4 of 4")).toBeInTheDocument();
        expect(
            screen.queryByRole("button", { name: /skip tour/i })
        ).not.toBeInTheDocument();

        await user.click(
            screen.getByRole("button", { name: /let's get started!/i })
        );

        await waitFor(() => {
            expect(
                screen.queryByRole("heading", { name: /you're all set!/i })
            ).not.toBeInTheDocument();
        });
        expect(localStorage.getItem("planbox_welcome_shown")).toBe("true");
    });

    it("stays closed when already shown and opens via Info button allowing Escape close", async () => {
        const user = userEvent.setup();
        localStorage.setItem("planbox_welcome_shown", "true");

        render(<WelcomeScreen />);

        expect(
            screen.queryByRole("heading", { name: /welcome to planbox!/i })
        ).not.toBeInTheDocument();

        await user.click(screen.getByRole("button", { name: /info/i }));

        expect(
            screen.getByRole("heading", { name: /welcome to planbox!/i })
        ).toBeInTheDocument();
        expect(
            screen.queryByRole("button", { name: /skip tour/i })
        ).not.toBeInTheDocument();

        await user.keyboard("{Escape}");

        await waitFor(() => {
            expect(
                screen.queryByRole("heading", { name: /welcome to planbox!/i })
            ).not.toBeInTheDocument();
        });
    });
});
