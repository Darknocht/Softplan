import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import dayjs from "dayjs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteTask, updateTaskStatus } from "../api";
import { TaskCard } from "../components/TaskCard";
import type { Task } from "../Task";

vi.mock("../api", () => ({
    deleteTask: vi.fn(),
    leaveTask: vi.fn(),
    updateTaskStatus: vi.fn(),
}));

const mockedDeleteTask = vi.mocked(deleteTask);
const mockedUpdateTaskStatus = vi.mocked(updateTaskStatus);

describe("TaskCard", () => {
    const baseTask: Task = {
        id: 42,
        title: "Prepare demo",
        role: "admin",
        description: "Review slides and code",
        status: "todo",
        date: dayjs("2026-12-20"),
        time: dayjs("2026-12-20T14:30:00"),
    };

    beforeEach(() => {
        mockedDeleteTask.mockReset();
        mockedUpdateTaskStatus.mockReset();
    });

    it("renders task title, description, formatted date and time", () => {
        render(<TaskCard task={baseTask} />);

        expect(screen.getByText("Prepare demo")).toBeInTheDocument();
        expect(
            screen.getByText("Review slides and code")
        ).toBeInTheDocument();
        expect(screen.getByText(/02:30 PM/)).toHaveTextContent(
            "02:30 PM 20/12/2026"
        );
    });

    it("renders without date or time when they are null and handles all status variants", () => {
        const { rerender } = render(
            <TaskCard
                task={{
                    ...baseTask,
                    status: "in-progress",
                    date: null,
                    time: null,
                }}
            />
        );

        expect(screen.queryByText(/20\/12\/2026/)).not.toBeInTheDocument();
        expect(
            screen.getByRole("combobox", { name: /status/i })
        ).toHaveTextContent("In progress");

        rerender(
            <TaskCard
                task={{
                    ...baseTask,
                    status: "done",
                    date: null,
                    time: null,
                }}
            />
        );

        expect(
            screen.getByRole("combobox", { name: /status/i })
        ).toHaveTextContent("Done");
    });

    it("updates task status via select and notifies onTaskUpdated", async () => {
        const user = userEvent.setup();
        const onTaskUpdated = vi.fn();
        const updatedTask: Task = { ...baseTask, status: "in-progress" };
        mockedUpdateTaskStatus.mockResolvedValueOnce(updatedTask);

        render(<TaskCard task={baseTask} onTaskUpdated={onTaskUpdated} />);

        await user.click(screen.getByRole("combobox", { name: /status/i }));
        const listbox = await screen.findByRole("listbox");
        await user.click(within(listbox).getByText("In progress"));

        await waitFor(() => {
            expect(mockedUpdateTaskStatus).toHaveBeenCalledWith(
                42,
                "in-progress"
            );
            expect(onTaskUpdated).toHaveBeenCalledWith(updatedTask);
        });
    });

    it("cancels deletion without calling deleteTask", async () => {
        const user = userEvent.setup();
        const onTaskDeleted = vi.fn();

        render(<TaskCard task={baseTask} onTaskDeleted={onTaskDeleted} />);

        await user.click(screen.getByRole("button", { name: /delete/i }));

        const dialog = await screen.findByRole("dialog");
        expect(
            within(dialog).getByText(/confirm deletion/i)
        ).toBeInTheDocument();

        await user.click(
            within(dialog).getByRole("button", { name: /cancel/i })
        );

        await waitFor(() => {
            expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        });
        expect(mockedDeleteTask).not.toHaveBeenCalled();
        expect(onTaskDeleted).not.toHaveBeenCalled();
    });

    it("deletes task upon confirmation and notifies onTaskDeleted", async () => {
        const user = userEvent.setup();
        const onTaskDeleted = vi.fn();
        mockedDeleteTask.mockResolvedValueOnce(undefined);

        render(<TaskCard task={baseTask} onTaskDeleted={onTaskDeleted} />);

        await user.click(screen.getByRole("button", { name: /delete/i }));

        const dialog = await screen.findByRole("dialog");
        await user.click(
            within(dialog).getByRole("button", { name: /^delete$/i })
        );

        await waitFor(() => {
            expect(mockedDeleteTask).toHaveBeenCalledWith(42);
            expect(onTaskDeleted).toHaveBeenCalledWith(42);
            expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        });
    });

    it("renders time alone when date is null", () => {
        render(
            <TaskCard
                task={{
                    ...baseTask,
                    date: null,
                    time: dayjs("2026-12-20T14:30:00"),
                }}
            />
        );

        expect(screen.getByText("02:30 PM")).toBeInTheDocument();
        expect(screen.queryByText(/20\/12\/2026/)).not.toBeInTheDocument();
    });

    it("allows dismissing the error alert after a failed status update", async () => {
        const user = userEvent.setup();
        mockedUpdateTaskStatus.mockRejectedValueOnce(new Error("Forbidden"));

        render(<TaskCard task={baseTask} />);

        await user.click(screen.getByRole("combobox", { name: /status/i }));
        const listbox = await screen.findByRole("listbox");
        await user.click(within(listbox).getByText("Done"));

        const alert = await screen.findByRole("alert");
        expect(alert).toHaveTextContent(/Could not change status/);

        await user.click(within(alert).getByRole("button", { name: /close/i }));
        expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    });

    it("dismisses the leave confirmation dialog via Cancel and Escape", async () => {
        const user = userEvent.setup();

        render(<TaskCard task={{ ...baseTask, role: "editor" }} />);

        await user.click(screen.getByRole("button", { name: "Leave task" }));
        const dialog = await screen.findByRole("dialog", { name: "Leave task?" });
        await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
        await waitFor(() => {
            expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        });

        await user.click(screen.getByRole("button", { name: "Leave task" }));
        expect(await screen.findByRole("dialog", { name: "Leave task?" })).toBeInTheDocument();
        await user.keyboard("{Escape}");
        await waitFor(() => {
            expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        });
    });
});
