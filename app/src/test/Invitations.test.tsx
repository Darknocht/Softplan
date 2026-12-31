import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import dayjs from "dayjs";
import { answerInvitation, deleteTask, getInvitations, getTasks, leaveTask, updateTaskStatus } from "../api";
import type { Task } from "../Task";
import { Notifications } from "../components/Notifications";
import TaskList from "../components/TaskList";
import { Calendar } from "../pages/Calendar";

vi.mock("../api", () => ({
    answerInvitation: vi.fn(), getInvitations: vi.fn(), getTasks: vi.fn(),
    deleteTask: vi.fn(), leaveTask: vi.fn(), updateTaskStatus: vi.fn(),
}));

const invite = { id: "7", title: "Sprint review", inviter: "Alex", role: "editor" as const, created_at: "2026-12-30" };
const task: Task = { id: 12, title: invite.title, description: "Team", time: null, date: dayjs(), role: "editor", status: "todo" };
const reader: Task = { ...task, role: "subscriber" };
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const status = () => screen.getByRole("combobox", { name: /status/i });

beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(getInvitations).mockResolvedValue([invite]);
    vi.mocked(getTasks).mockResolvedValue([task]);
});
afterEach(() => { vi.useRealTimers(); });

async function inbox() {
    const user = userEvent.setup();
    render(<><Notifications /><TaskList reload={false} /></>);
    await user.click(await screen.findByRole("button", { name: "Notifications (1)" }));
    expect(await screen.findByText("Invited by Alex")).toBeInTheDocument();
    return user;
}

describe("Task invitation decisions", () => {
    it("loads the task list immediately after accepting", async () => {
        vi.mocked(getTasks).mockResolvedValueOnce([]);
        const user = await inbox();
        expect(screen.queryByText("Team")).not.toBeInTheDocument();
        await user.click(button("Accept"));
        expect(answerInvitation).toHaveBeenCalledWith("7", "accept");
        expect(await screen.findByText("No pending invitations.")).toBeInTheDocument();
        await user.click(button("Close"));
        expect(await screen.findByText("Team")).toBeInTheDocument();
    });

    it("declines without granting access", async () => {
        vi.mocked(getTasks).mockResolvedValue([]);
        const user = await inbox();
        await user.click(button("Decline"));
        expect(answerInvitation).toHaveBeenCalledWith("7", "decline");
        expect(await screen.findByText("Invitation declined.")).toBeInTheDocument();
        expect(getTasks).toHaveBeenCalledTimes(1);
        expect(screen.queryByText("Team")).not.toBeInTheDocument();
    });

    it("reloads a stale invitation and shows a failure instead of success", async () => {
        vi.mocked(answerInvitation).mockRejectedValueOnce(new Error("expired"));
        const user = await inbox();
        vi.mocked(getInvitations).mockResolvedValue([]);
        await user.click(button("Accept"));
        expect(await screen.findByText(/Could not respond/)).toBeInTheDocument();
        expect(await screen.findByText("No pending invitations.")).toBeInTheDocument();
        expect(screen.queryByText(/Invitation accepted/)).not.toBeInTheDocument();
    });

    it("shows a retry alert when loading invitations fails and closes with Escape", async () => {
        vi.mocked(getInvitations)
            .mockRejectedValueOnce(new Error("Network"))
            .mockRejectedValueOnce(new Error("Network"))
            .mockResolvedValueOnce([invite]);
        const user = userEvent.setup();
        render(<Notifications />);
        await user.click(screen.getByRole("button", { name: "Notifications (0)" }));
        expect(await screen.findByText("Could not refresh invitations.")).toBeInTheDocument();

        await user.click(button("Retry"));
        expect(await screen.findByText("Invited by Alex")).toBeInTheDocument();
        expect(screen.queryByText("Could not refresh invitations.")).not.toBeInTheDocument();

        button("Accept").focus();
        await user.keyboard("{Escape}");
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    });
});

describe("Shared task actions", () => {
    it.each(["list", "calendar"])("updates editor permissions in both directions on focus in %s", async view => {
        vi.mocked(getTasks).mockResolvedValueOnce([reader]).mockResolvedValueOnce([task]).mockResolvedValue([reader]);
        render(view === "list" ? <TaskList reload={false} /> : <Calendar />);
        await screen.findByText("Read only");
        expect(status()).toHaveAttribute("aria-disabled", "true");
        act(() => { window.dispatchEvent(new Event("focus")); });
        await screen.findByText("Editor");
        expect(status()).not.toHaveAttribute("aria-disabled", "true");
        act(() => { window.dispatchEvent(new Event("focus")); });
        await screen.findByText("Read only");
        expect(status()).toHaveAttribute("aria-disabled", "true");
    });

    it("ignores a slow response if a newer request has already loaded the editor role", async () => {
        let finish!: (rows: Task[]) => void;
        vi.mocked(getTasks).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
        render(<TaskList reload={false} />);
        act(() => { window.dispatchEvent(new Event("focus")); });
        await screen.findByText("Editor");
        await act(async () => { finish([reader]); });
        expect(status()).not.toHaveAttribute("aria-disabled", "true");
    });

    it("refreshes an open tab periodically and stops on unmount", async () => {
        vi.useFakeTimers();
        vi.mocked(getTasks).mockResolvedValueOnce([reader]);
        const page = render(<TaskList reload={false} />);
        await act(async () => { await vi.advanceTimersByTimeAsync(1); });
        expect(status()).toHaveAttribute("aria-disabled", "true");
        await act(async () => { await vi.advanceTimersByTimeAsync(12000); });
        expect(status()).not.toHaveAttribute("aria-disabled", "true");
        page.unmount();
        await act(async () => { await vi.advanceTimersByTimeAsync(24000); });
        expect(getTasks).toHaveBeenCalledTimes(2);
    });

    it("refreshes a revoked role when an edit fails", async () => {
        const user = userEvent.setup();
        vi.mocked(updateTaskStatus).mockRejectedValueOnce(new Error("Forbidden"));
        vi.mocked(getTasks).mockResolvedValueOnce([task]).mockResolvedValue([reader]);
        render(<TaskList reload={false} />);
        await screen.findByText("Editor");
        await user.click(status());
        await user.click(await screen.findByRole("option", { name: "Done" }));
        expect(await screen.findByText(/Could not change status/)).toBeInTheDocument();
        await screen.findByText("Read only");
        expect(status()).toHaveAttribute("aria-disabled", "true");
        expect(status()).toHaveTextContent("To do");
    });

    it.each([reader, task])("leaves as $role after confirmation and never deletes the task", async row => {
        const user = userEvent.setup();
        vi.mocked(getTasks).mockResolvedValue([row]);
        render(<TaskList reload={false} />);
        await user.click(await screen.findByRole("button", { name: "Leave task" }));
        const dialog = within(await screen.findByRole("dialog", { name: "Leave task?" }));
        expect(leaveTask).not.toHaveBeenCalled();
        await user.click(dialog.getByRole("button", { name: "Leave task" }));
        expect(leaveTask).toHaveBeenCalledWith(12);
        expect(deleteTask).not.toHaveBeenCalled();
        await waitFor(() => expect(screen.queryByText("Team")).not.toBeInTheDocument());
    });

    it("keeps the task on a failed leave request", async () => {
        const user = userEvent.setup();
        vi.mocked(leaveTask).mockRejectedValueOnce(new Error("offline"));
        render(<TaskList reload={false} />);
        await user.click(await screen.findByRole("button", { name: "Leave task" }));
        const dialog = within(await screen.findByRole("dialog"));
        await user.click(dialog.getByRole("button", { name: "Leave task" }));
        expect(await screen.findByText(/Could not leave/)).toBeInTheDocument();
        expect(screen.getByText("Team")).toBeInTheDocument();
    });
});
