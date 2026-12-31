import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import dayjs from "dayjs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteTask, getTasks, updateTaskStatus } from "../api";
import TaskList from "../components/TaskList";
import type { Task } from "../Task";

vi.mock("../api", () => ({
    getTasks: vi.fn(),
    deleteTask: vi.fn(),
    updateTaskStatus: vi.fn(),
}));

const mockedGetTasks = vi.mocked(getTasks);
const mockedDeleteTask = vi.mocked(deleteTask);
const mockedUpdateTaskStatus = vi.mocked(updateTaskStatus);

describe("TaskList", () => {
    const initialTasks: Task[] = [
        {
            id: 1,
            title: "Write tests",
            role: "admin",
            description: "Cover components",
            status: "todo",
            date: dayjs("2026-12-16"),
            time: dayjs("2026-12-16T09:30:00"),
        },
        {
            id: 2,
            title: "Ship release",
            description: "Deploy frontend",
            status: "in-progress",
            date: null,
            time: null,
        },
    ];

    beforeEach(() => {
        mockedGetTasks.mockReset();
        mockedDeleteTask.mockReset();
        mockedUpdateTaskStatus.mockReset();
    });

    it("fetches and displays tasks on mount and reloads when reload prop changes", async () => {
        mockedGetTasks
            .mockResolvedValueOnce(initialTasks)
            .mockResolvedValueOnce([initialTasks[0]]);

        const { rerender } = render(<TaskList reload={false} />);

        expect(await screen.findByText("Write tests")).toBeInTheDocument();
        expect(screen.getByText("Ship release")).toBeInTheDocument();
        expect(mockedGetTasks).toHaveBeenCalledTimes(1);

        rerender(<TaskList reload={true} />);

        await waitFor(() => {
            expect(mockedGetTasks).toHaveBeenCalledTimes(2);
            expect(screen.queryByText("Ship release")).not.toBeInTheDocument();
        });
    });

    it("updates a task in the list when TaskCard changes status", async () => {
        const user = userEvent.setup();
        mockedGetTasks.mockResolvedValueOnce(initialTasks);
        mockedUpdateTaskStatus.mockResolvedValueOnce({
            ...initialTasks[0],
            status: "done",
        });

        render(<TaskList reload={false} />);

        expect(await screen.findByText("Write tests")).toBeInTheDocument();

        const statusInputs = screen.getAllByRole("combobox", {
            name: /status/i,
        });
        await user.click(statusInputs[0]);

        const listbox = await screen.findByRole("listbox");
        await user.click(within(listbox).getByText("Done"));

        await waitFor(() => {
            expect(mockedUpdateTaskStatus).toHaveBeenCalledWith(1, "done");
            expect(statusInputs[0]).toHaveTextContent("Done");
        });
    });

    it("removes a task from the list when TaskCard deletes it", async () => {
        const user = userEvent.setup();
        mockedGetTasks.mockResolvedValueOnce(initialTasks);
        mockedDeleteTask.mockResolvedValueOnce(undefined);

        render(<TaskList reload={false} />);

        expect(await screen.findByText("Write tests")).toBeInTheDocument();

        const deleteButtons = screen.getAllByRole("button", {
            name: /delete/i,
        });
        await user.click(deleteButtons[0]);

        const dialog = await screen.findByRole("dialog");
        await user.click(
            within(dialog).getByRole("button", { name: /^delete$/i })
        );

        await waitFor(() => {
            expect(mockedDeleteTask).toHaveBeenCalledWith(1);
            expect(screen.queryByText("Write tests")).not.toBeInTheDocument();
            expect(screen.getByText("Ship release")).toBeInTheDocument();
        });
    });

    it("shows a warning alert when loading fails and retries successfully", async () => {
        const user = userEvent.setup();
        mockedGetTasks
            .mockRejectedValueOnce(new Error("Network error"))
            .mockResolvedValueOnce(initialTasks);

        render(<TaskList reload={false} />);

        expect(
            await screen.findByText("Could not refresh tasks.")
        ).toBeInTheDocument();

        await user.click(screen.getByRole("button", { name: "Retry" }));

        expect(await screen.findByText("Write tests")).toBeInTheDocument();
        expect(
            screen.queryByText("Could not refresh tasks.")
        ).not.toBeInTheDocument();
        expect(mockedGetTasks).toHaveBeenCalledTimes(2);
    });
});
