import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import dayjs from "dayjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { getCurrentUser, getTasks, getTaskShares, searchUsers, shareTask } from "../api";
import { TaskCard } from "../components/TaskCard";
import type { Task } from "../Task";

vi.mock("../api", () => ({
    getCurrentUser: vi.fn(),
    getTasks: vi.fn(),
    getTaskShares: vi.fn(),
    searchUsers: vi.fn(),
    shareTask: vi.fn(),
    createTask: vi.fn(),
    deleteTask: vi.fn(),
    updateTaskStatus: vi.fn(),
}));

const task: Task = {
    id: 42, title: "Sprint demo", description: "Check sharing",
    status: "todo", date: dayjs(), time: null, role: "admin",
};
const owner = { id: 1, username: "Alex", email: "alex@example.test", created_at: "2026-01-01" };
const member = { id: 2, username: "Sam", email: "sam@example.test" };
const creator = { user_id: 1, username: owner.username, email: owner.email, role: "admin" as const, is_creator: true };
const editor = { user_id: 2, username: member.username, email: member.email, role: "editor" as const };

beforeEach(() => {
    vi.resetAllMocks();
    sessionStorage.setItem("token", "test-session");
    localStorage.setItem("planbox_welcome_shown", "true");
    vi.mocked(getCurrentUser).mockResolvedValue(owner);
    vi.mocked(getTasks).mockResolvedValue([task]);
    vi.mocked(getTaskShares).mockResolvedValue([creator]);
    vi.mocked(searchUsers).mockResolvedValue([member]);
    vi.mocked(shareTask).mockResolvedValue(editor);
});

afterEach(() => {
    window.history.replaceState({}, "", "/");
    localStorage.removeItem("planbox_welcome_shown");
});

async function openDialog() {
    const user = userEvent.setup();
    render(<TaskCard task={task} />);
    await user.click(screen.getByRole("button", { name: "Teilen" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Aufgabe teilen" }));
    return { user, dialog };
}

async function selectMember() {
    const { user, dialog } = await openDialog();
    await user.type(dialog.getByLabelText("Benutzername oder E-Mail"), " Sam ");
    await user.click(dialog.getByRole("button", { name: "Suchen" }));
    await user.click(await dialog.findByRole("button", { name: /sam@example.test/i }));
    return { user, dialog, submit: dialog.getByRole("button", { name: "Teilen" }) };
}

describe("Issue 4 – task sharing", () => {
    it.each(["/", "/calendar"])("shows sharing for the owner via the real route %s", async (path) => {
        window.history.replaceState({}, "", path);
        render(<App />);
        expect(await screen.findByText(task.title)).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Teilen" })).toBeEnabled();
        expect(getTaskShares).not.toHaveBeenCalled();
    });

    it.each(["editor", "subscriber", undefined] as const)(
        "restricts task actions for role %s", (role) => {
            render(<TaskCard task={{ ...task, role }} />);
            expect(screen.queryByRole("button", { name: "Teilen" })).not.toBeInTheDocument();
            expect(screen.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
            const status = screen.getByRole("combobox", { name: /status/i });
            expect(status.getAttribute("aria-disabled") === "true").toBe(role !== "editor");
        }
    );

    it("trims the query and invalidates a selection when the query changes", async () => {
        const { user, dialog, submit } = await selectMember();
        expect(searchUsers).toHaveBeenCalledWith("Sam");
        expect(submit).toBeEnabled();
        await user.clear(dialog.getByLabelText("Benutzername oder E-Mail"));
        expect(submit).toBeDisabled();
        expect(dialog.getByRole("button", { name: "Suchen" })).toBeDisabled();
        expect(shareTask).not.toHaveBeenCalled();
    });

    it("does not allow sharing an empty search result", async () => {
        vi.mocked(searchUsers).mockResolvedValue([]);
        const { user, dialog } = await openDialog();
        await user.type(dialog.getByLabelText("Benutzername oder E-Mail"), "Nobody");
        await user.click(dialog.getByRole("button", { name: "Suchen" }));
        expect(await dialog.findByText("Kein Benutzer gefunden.")).toBeInTheDocument();
        expect(dialog.getByRole("button", { name: "Teilen" })).toBeDisabled();
        expect(shareTask).not.toHaveBeenCalled();
    });

    it("sends the chosen role once, refreshes shares and returns to read-only", async () => {
        vi.mocked(getTaskShares).mockResolvedValueOnce([creator]).mockResolvedValue([creator, editor]);
        const { user, dialog, submit } = await selectMember();
        expect(getTaskShares).toHaveBeenCalledWith(42);
        const select = dialog.getByRole("combobox", { name: "Berechtigung" });
        expect(select).toHaveTextContent("Nur lesen");
        await user.click(select);
        await user.click(await screen.findByRole("option", { name: "Bearbeiten" }));
        await user.click(submit);
        expect(shareTask).toHaveBeenCalledTimes(1);
        expect(shareTask).toHaveBeenCalledWith(42, member.email, "editor");
        expect(await dialog.findByText("Sam – editor")).toBeInTheDocument();
        expect(getTaskShares).toHaveBeenCalledTimes(2);
        expect(submit).toBeDisabled();
        expect(select).toHaveTextContent("Nur lesen");
    });

    it("keeps the selection on a rejected share and never reports success", async () => {
        vi.mocked(shareTask).mockRejectedValueOnce(new Error("Forbidden"));
        const { user, dialog, submit } = await selectMember();
        await user.click(submit);
        expect(await dialog.findByText(/Aufgabe konnte nicht geteilt werden/)).toBeInTheDocument();
        expect(shareTask).toHaveBeenCalledWith(42, member.email, "subscriber");
        expect(dialog.queryByText(/erfolgreich geteilt/)).not.toBeInTheDocument();
        expect(submit).toBeEnabled();
    });

    it("distinguishes a successful share from a later refresh failure", async () => {
        vi.mocked(getTaskShares).mockResolvedValueOnce([creator]).mockRejectedValueOnce(new Error("Network"));
        const { user, dialog, submit } = await selectMember();
        await user.click(submit);
        expect(await dialog.findByText(/Freigabeliste konnte nicht aktualisiert/)).toBeInTheDocument();
        expect(dialog.getByText("Aufgabe erfolgreich geteilt.")).toBeInTheDocument();
        expect(shareTask).toHaveBeenCalledTimes(1);
        expect(submit).toBeDisabled();
    });

    it("does not overwrite a new share with a slower initial request", async () => {
        let finishLoading!: (data: typeof creator[]) => void;
        vi.mocked(getTaskShares).mockReturnValueOnce(new Promise(resolve => { finishLoading = resolve; }));
        const { submit } = await selectMember();
        expect(submit).toBeDisabled();
        finishLoading([creator]);
        await waitFor(() => expect(submit).toBeEnabled());
    });
});
