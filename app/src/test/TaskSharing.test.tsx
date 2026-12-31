import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import dayjs from "dayjs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { cancelInvitation, removeMember, updateShareRole, getCurrentUser, getTasks, getTaskShares, searchUsers, shareTask } from "../api";
import { TaskCard } from "../components/TaskCard";
import type { Task } from "../Task";

vi.mock("../api", () => ({
    getCurrentUser: vi.fn(),
    getInvitations: vi.fn(async () => []),
    updateShareRole: vi.fn(),
    cancelInvitation: vi.fn(),
    removeMember: vi.fn(),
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
    vi.mocked(shareTask).mockResolvedValue({ ...editor, invitation_id: 9 });
});

afterEach(() => {
    window.history.replaceState({}, "", "/");
    localStorage.removeItem("planbox_welcome_shown");
});

async function openDialog() {
    const user = userEvent.setup();
    render(<TaskCard task={task} />);
    await user.click(screen.getByRole("button", { name: "Share" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Share task" }));
    return { user, dialog };
}

async function selectMember() {
    const { user, dialog } = await openDialog();
    await user.type(dialog.getByLabelText("Username or email"), " Sam ");
    await user.click(dialog.getByRole("button", { name: "Search" }));
    await user.click(await dialog.findByRole("button", { name: /sam@example.test/i }));
    return { user, dialog, submit: dialog.getByRole("button", { name: "Send invitation" }) };
}

describe("Issue 4 – task sharing", () => {
    it.each(["/", "/calendar"])("shows sharing for the owner via the real route %s", async (path) => {
        window.history.replaceState({}, "", path);
        render(<App />);
        expect(await screen.findByText(task.title)).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Share" })).toBeEnabled();
        expect(getTaskShares).not.toHaveBeenCalled();
    });

    it.each(["editor", "subscriber", undefined] as const)(
        "restricts task actions for role %s", (role) => {
            render(<TaskCard task={{ ...task, role }} />);
            expect(screen.queryByRole("button", { name: "Share" })).not.toBeInTheDocument();
            expect(screen.queryByRole("button", { name: "Delete" })).not.toBeInTheDocument();
            const status = screen.getByRole("combobox", { name: /status/i });
            expect(status.getAttribute("aria-disabled") === "true").toBe(role !== "editor");
        }
    );

    it("names the current task and lets Enter search without granting access", async () => {
        const { user, dialog } = await openDialog();
        expect(dialog.getByText(task.title)).toBeInTheDocument();
        await user.type(dialog.getByLabelText("Username or email"), "Sam{Enter}");
        expect(searchUsers).toHaveBeenCalledTimes(1);
        expect(await dialog.findByRole("button", { name: /sam@example.test/i })).toBeEnabled();
        expect(dialog.getByRole("button", { name: "Send invitation" })).toBeDisabled();
        expect(shareTask).not.toHaveBeenCalled();
    });

    it("displays the owner's role as a label and keeps the dialog usable on search errors", async () => {
        vi.mocked(searchUsers).mockRejectedValueOnce(new Error("Network error"));
        const { user, dialog } = await openDialog();
        const list = within(await dialog.findByRole("list", { name: "Shared with" }));
        expect(await list.findByText("Administrator")).toBeInTheDocument();
        expect(list.getByText("Owner")).toBeInTheDocument();
        await user.type(dialog.getByLabelText("Username or email"), "Sam{Enter}");
        expect(await dialog.findByText(/Could not search/)).toBeInTheDocument();
        await user.click(dialog.getByRole("button", { name: "Search" }));
        expect(await dialog.findByRole("button", { name: /sam@example.test/i })).toBeEnabled();
        expect(shareTask).not.toHaveBeenCalled();
    });

    it("never carries an administrator selection over to another result", async () => {
        const other = { id: 3, username: "Sara", email: "sara@example.test" };
        vi.mocked(searchUsers).mockResolvedValue([member, other]);
        const { user, dialog } = await openDialog();
        await user.type(dialog.getByLabelText("Username or email"), "Sa{Enter}");
        await user.click(await dialog.findByRole("button", { name: /sam@example.test/i }));
        const permission = dialog.getByRole("combobox", { name: "Permission" });
        await user.click(permission);
        await user.click(await screen.findByRole("option", { name: "Administrator" }));
        expect(dialog.getByText(/share and delete/i)).toBeInTheDocument();
        await user.click(dialog.getByRole("button", { name: /sara@example.test/i }));
        expect(permission).toHaveTextContent("Read only");
        await user.click(dialog.getByRole("button", { name: "Send invitation" }));
        expect(shareTask).toHaveBeenCalledWith(42, other.id, "subscriber");
    });

    it("preselects existing access and updates the role of the same member", async () => {
        vi.mocked(getTaskShares).mockResolvedValueOnce([creator, editor])
            .mockResolvedValue([creator, { ...editor, role: "subscriber" }]);
        const { user, dialog } = await openDialog();
        await user.type(dialog.getByLabelText("Username or email"), "Sam{Enter}");
        await user.click(await dialog.findByRole("button", { name: /sam@example.test/i }));
        const permission = dialog.getByRole("combobox", { name: "Permission" });
        const update = dialog.getByRole("button", { name: "Update access" });
        expect(permission).toHaveTextContent("Editor");
        expect(update).toBeDisabled();
        await user.click(permission);
        await user.click(await screen.findByRole("option", { name: "Read only" }));
        await user.click(update);
        expect(updateShareRole).toHaveBeenCalledWith(42, member.id, "subscriber");
        expect(shareTask).not.toHaveBeenCalled();
        expect(await dialog.findByText("Access updated.")).toBeInTheDocument();
        expect(dialog.getAllByText("Sam")).toHaveLength(1);
    });

    it("trims the query and invalidates a selection when the query changes", async () => {
        const { user, dialog, submit } = await selectMember();
        expect(searchUsers).toHaveBeenCalledWith("Sam");
        expect(submit).toBeEnabled();
        await user.clear(dialog.getByLabelText("Username or email"));
        expect(submit).toBeDisabled();
        expect(dialog.getByRole("button", { name: "Search" })).toBeDisabled();
        expect(shareTask).not.toHaveBeenCalled();
    });

    it("does not allow sharing an empty search result", async () => {
        vi.mocked(searchUsers).mockResolvedValue([]);
        const { user, dialog } = await openDialog();
        await user.type(dialog.getByLabelText("Username or email"), "Nobody");
        await user.click(dialog.getByRole("button", { name: "Search" }));
        expect(await dialog.findByText("No users found.")).toBeInTheDocument();
        expect(dialog.getByRole("button", { name: "Send invitation" })).toBeDisabled();
        expect(shareTask).not.toHaveBeenCalled();
    });

    it("sends the chosen role once, refreshes shares and returns to read-only", async () => {
        vi.mocked(getTaskShares).mockResolvedValueOnce([creator]).mockResolvedValue([creator, { ...editor, invitation_id: 9 }]);
        const { user, dialog, submit } = await selectMember();
        expect(getTaskShares).toHaveBeenCalledWith(42);
        const select = dialog.getByRole("combobox", { name: "Permission" });
        expect(select).toHaveTextContent("Read only");
        await user.click(select);
        await user.click(await screen.findByRole("option", { name: "Editor" }));
        await user.click(submit);
        expect(shareTask).toHaveBeenCalledTimes(1);
        expect(shareTask).toHaveBeenCalledWith(42, member.id, "editor");
        const list = within(await dialog.findByRole("list", { name: "Pending invitations" }));
        expect(await list.findByText("Sam")).toBeInTheDocument();
        expect(list.getByText("Editor")).toBeInTheDocument();
        expect(getTaskShares).toHaveBeenCalledTimes(2);
        expect(submit).toBeDisabled();
        expect(select).toHaveTextContent("Read only");
    });

    it("keeps the selection on a rejected share and never reports success", async () => {
        vi.mocked(shareTask).mockRejectedValueOnce(new Error("Forbidden"));
        const { user, dialog, submit } = await selectMember();
        await user.click(submit);
        expect(await dialog.findByText(/Could not send the invitation/)).toBeInTheDocument();
        expect(shareTask).toHaveBeenCalledWith(42, member.id, "subscriber");
        expect(dialog.queryByText(/Invitation sent/)).not.toBeInTheDocument();
        expect(submit).toBeEnabled();
    });

    it("distinguishes a successful share from a later refresh failure", async () => {
        vi.mocked(getTaskShares).mockResolvedValueOnce([creator]).mockRejectedValueOnce(new Error("Network"));
        const { user, dialog, submit } = await selectMember();
        await user.click(submit);
        expect(await dialog.findByText(/Could not refresh the list/)).toBeInTheDocument();
        expect(dialog.getByText("Invitation sent.")).toBeInTheDocument();
        expect(shareTask).toHaveBeenCalledTimes(1);
        expect(submit).toBeDisabled();
    });

    it("blocks role changes when the current list of shares could not be loaded", async () => {
        vi.mocked(getTaskShares).mockRejectedValueOnce(new Error("Network"));
        const { user, dialog, submit } = await selectMember();
        expect(await dialog.findByText(/Could not load current access/)).toBeInTheDocument();
        expect(dialog.getByRole("combobox", { name: "Permission" })).toHaveAttribute("aria-disabled", "true");
        expect(submit).toBeDisabled();
        await user.click(dialog.getByRole("button", { name: "Close" }));
        expect(shareTask).not.toHaveBeenCalled();
    });

    it("protects the owner's role even if search returns the owner with a string ID", async () => {
        vi.mocked(searchUsers).mockResolvedValueOnce([{ ...owner, id: String(owner.id) }]);
        const { user, dialog } = await openDialog();
        await user.type(dialog.getByLabelText("Username or email"), "Alex{Enter}");
        await user.click(await dialog.findByRole("button", { name: /alex@example.test/i }));
        expect(dialog.getByText("The owner's access cannot be changed.")).toBeInTheDocument();
        expect(dialog.getByRole("combobox", { name: "Permission" })).toHaveAttribute("aria-disabled", "true");
        expect(dialog.getByRole("button", { name: "Update access" })).toBeDisabled();
        expect(shareTask).not.toHaveBeenCalled();
    });

    it("does not overwrite a new share with a slower initial request", async () => {
        let finishLoading!: (data: typeof creator[]) => void;
        vi.mocked(getTaskShares).mockReturnValueOnce(new Promise(resolve => { finishLoading = resolve; }));
        const { submit } = await selectMember();
        expect(submit).toBeDisabled();
        finishLoading([creator]);
        await waitFor(() => expect(submit).toBeEnabled());
    });
    it("changes an existing role from the member row without searching", async () => {
        vi.mocked(getTaskShares).mockResolvedValue([creator, editor]);
        const { user, dialog } = await openDialog();
        await user.click(await dialog.findByRole("button", { name: /Change role for Sam/ }));
        await user.click(await screen.findByRole("menuitem", { name: "Read only" }));
        expect(updateShareRole).not.toHaveBeenCalled();
        await user.click(await screen.findByRole("button", { name: "Save role" }));
        expect(updateShareRole).toHaveBeenCalledWith(42, 2, "subscriber");
        expect(searchUsers).not.toHaveBeenCalled();
        expect(await dialog.findByText("Access updated.")).toBeInTheDocument();
    });

    it("removes a member only after confirmation and protects the owner", async () => {
        vi.mocked(getTaskShares).mockResolvedValueOnce([creator, editor]);
        const { user, dialog } = await openDialog();
        expect(dialog.queryByRole("button", { name: "Remove Alex" })).not.toBeInTheDocument();
        await user.click(await dialog.findByRole("button", { name: "Remove Sam" }));
        expect(removeMember).not.toHaveBeenCalled();
        await user.click(await screen.findByRole("button", { name: "Remove member" }));
        expect(removeMember).toHaveBeenCalledWith(42, 2);
        expect(await dialog.findByText("Member removed.")).toBeInTheDocument();
        expect(dialog.queryByText("Sam")).not.toBeInTheDocument();
    });

    it("cancels an invitation by invitation ID without deleting a membership", async () => {
        vi.mocked(getTaskShares).mockResolvedValueOnce([creator, { ...editor, invitation_id: 17 }]);
        const { user, dialog } = await openDialog();
        await user.click(await dialog.findByRole("button", { name: "Cancel invitation for Sam" }));
        await user.click(await screen.findByRole("button", { name: "Cancel invitation" }));
        expect(cancelInvitation).toHaveBeenCalledWith(42, 17);
        expect(removeMember).not.toHaveBeenCalled();
        expect(await dialog.findByText("Invitation cancelled.")).toBeInTheDocument();
    });

    it("ignores whitespace-only search form submissions", async () => {
        const { user, dialog } = await openDialog();
        const input = dialog.getByLabelText("Username or email");
        await user.type(input, "   ");
        fireEvent.submit(input.closest("form")!);
        expect(searchUsers).not.toHaveBeenCalled();
    });

    it("closes the role menu and confirmation dialog without changing access", async () => {
        vi.mocked(getTaskShares).mockResolvedValue([creator, editor]);
        const { user, dialog } = await openDialog();

        await user.click(await dialog.findByRole("button", { name: /Change role for Sam/ }));
        expect(await screen.findByRole("menu")).toBeInTheDocument();
        await user.keyboard("{Escape}");
        await waitFor(() => expect(screen.queryByRole("menu")).not.toBeInTheDocument());

        await user.click(dialog.getByRole("button", { name: "Remove Sam" }));
        await user.click(await screen.findByRole("button", { name: "Back" }));
        await waitFor(() => expect(screen.queryByRole("button", { name: "Back" })).not.toBeInTheDocument());

        await user.click(dialog.getByRole("button", { name: "Remove Sam" }));
        (await screen.findByRole("button", { name: "Back" })).focus();
        await user.keyboard("{Escape}");
        await waitFor(() => expect(screen.queryByRole("button", { name: "Back" })).not.toBeInTheDocument());

        expect(updateShareRole).not.toHaveBeenCalled();
        expect(removeMember).not.toHaveBeenCalled();
    });

    it("labels the current non-creator user as You and prevents self-editing", async () => {
        vi.mocked(getTaskShares).mockResolvedValue([creator, { ...editor, role: "admin", is_self: true }]);
        const { user, dialog } = await openDialog();
        const list = within(await dialog.findByRole("list", { name: "Shared with" }));
        expect(list.getByText("You")).toBeInTheDocument();

        await user.type(dialog.getByLabelText("Username or email"), "Sam{Enter}");
        await user.click(await dialog.findByRole("button", { name: /sam@example.test/i }));
        expect(dialog.getByText("You cannot change your own access.")).toBeInTheDocument();
        expect(dialog.getByRole("combobox", { name: "Permission" })).toHaveAttribute("aria-disabled", "true");
        expect(dialog.getByRole("button", { name: "Update access" })).toBeDisabled();
    });

    it("shows Invited state and blocks re-inviting a user with a pending invitation", async () => {
        vi.mocked(getTaskShares).mockResolvedValue([creator, { ...editor, invitation_id: 17 }]);
        const { user, dialog } = await openDialog();
        await user.type(dialog.getByLabelText("Username or email"), "Sam{Enter}");
        await user.click(await dialog.findByRole("button", { name: /sam@example.test/i }));
        expect(dialog.getByText("Invitation pending. Cancel it before inviting again.")).toBeInTheDocument();
        expect(dialog.getByRole("combobox", { name: "Permission" })).toHaveAttribute("aria-disabled", "true");
        expect(dialog.getByRole("button", { name: "Invited" })).toBeDisabled();
        expect(shareTask).not.toHaveBeenCalled();
    });
});
