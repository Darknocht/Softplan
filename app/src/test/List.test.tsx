import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import dayjs from "dayjs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTask, getTasks } from "../api";
import { List } from "../pages/List";
import type { Task } from "../Task";

vi.mock("../api", () => ({
    getTasks: vi.fn(),
    createTask: vi.fn(),
    deleteTask: vi.fn(),
    updateTaskStatus: vi.fn(),
}));

const mockedGetTasks = vi.mocked(getTasks);
const mockedCreateTask = vi.mocked(createTask);

describe("List page", () => {
    beforeEach(() => {
        localStorage.setItem("planbox_welcome_shown", "true");
        mockedGetTasks.mockReset();
        mockedCreateTask.mockReset();
    });

    it("renders TaskForm, TaskList, and WelcomeScreen and reloads tasks after creation", async () => {
        const user = userEvent.setup();
        const initialTask: Task = {
            id: 1,
            title: "Initial task",
            description: "First item",
            status: "todo",
            date: null,
            time: null,
        };
        const createdTask: Task = {
            id: 2,
            title: "New task",
            description: "Created from List",
            status: "todo",
            date: dayjs("2026-12-20"),
            time: dayjs("2026-12-20T10:00:00"),
        };

        mockedGetTasks
            .mockResolvedValueOnce([initialTask])
            .mockResolvedValueOnce([initialTask, createdTask]);
        mockedCreateTask.mockResolvedValueOnce(createdTask);

        render(<List />);

        expect(await screen.findByText("Initial task")).toBeInTheDocument();
        expect(
            screen.getByRole("button", { name: /info/i })
        ).toBeInTheDocument();

        await user.click(screen.getByRole("button", { name: /^task$/i }));
        fireEvent.change(screen.getByLabelText(/title/i), {
            target: { value: "New task" },
        });
        fireEvent.change(screen.getByLabelText(/description/i), {
            target: { value: "Created from List" },
        });
        await user.click(screen.getByRole("button", { name: /create$/i }));

        await waitFor(() => {
            expect(mockedGetTasks).toHaveBeenCalledTimes(2);
            expect(screen.getByText("New task")).toBeInTheDocument();
        });
    });
});
