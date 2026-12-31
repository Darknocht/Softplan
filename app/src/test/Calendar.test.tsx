import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import dayjs from "dayjs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { deleteTask, getTasks, updateTaskStatus } from "../api";
import { Calendar } from "../pages/Calendar";
import type { Task } from "../Task";

vi.mock("../api", () => ({
    getTasks: vi.fn(),
    deleteTask: vi.fn(),
    updateTaskStatus: vi.fn(),
}));

const mockedGetTasks = vi.mocked(getTasks);
const mockedDeleteTask = vi.mocked(deleteTask);
const mockedUpdateTaskStatus = vi.mocked(updateTaskStatus);

describe("Calendar page", () => {
    const today = dayjs();
    const yesterday = today.subtract(1, "day");
    const nextMonthDate = today.add(1, "month");

    const tasks: Task[] = [
        {
            id: 1,
            title: "Today task",
            role: "admin",
            description: "Due today",
            status: "todo",
            date: today,
            time: dayjs("2026-12-16T09:00:00"),
        },
        {
            id: 2,
            title: "Yesterday task",
            description: "Due yesterday",
            status: "in-progress",
            date: yesterday,
            time: null,
        },
        {
            id: 3,
            title: "Next month task",
            description: "Future",
            status: "done",
            date: nextMonthDate,
            time: null,
        },
        {
            id: 4,
            title: "Unscheduled task",
            description: "No date",
            status: "todo",
            date: null,
            time: null,
        },
    ];

    beforeEach(() => {
        mockedGetTasks.mockReset();
        mockedDeleteTask.mockReset();
        mockedUpdateTaskStatus.mockReset();
    });

    it("filters tasks by day, navigates prev/next, and switches between Day, Week, and Month tabs", async () => {
        const user = userEvent.setup();
        mockedGetTasks.mockResolvedValueOnce(tasks);

        render(<Calendar />);

        expect(
            screen.getByText(today.format("ddd, MMM D YYYY"))
        ).toBeInTheDocument();
        expect(await screen.findByText("Today task")).toBeInTheDocument();
        expect(screen.queryByText("Yesterday task")).not.toBeInTheDocument();
        expect(screen.queryByText("Unscheduled task")).not.toBeInTheDocument();

        // Navigate to previous day and back to today
        const prevButton = screen
            .getByTestId("ArrowBackIosNewIcon")
            .closest("button")!;
        const nextButton = screen
            .getByTestId("ArrowForwardIosIcon")
            .closest("button")!;

        await user.click(prevButton);
        expect(
            screen.getByText(yesterday.format("ddd, MMM D YYYY"))
        ).toBeInTheDocument();
        expect(screen.getByText("Yesterday task")).toBeInTheDocument();
        expect(screen.queryByText("Today task")).not.toBeInTheDocument();

        await user.click(nextButton);
        expect(screen.getByText("Today task")).toBeInTheDocument();

        // Switch to Week tab
        await user.click(screen.getByRole("tab", { name: "Week" }));
        const expectedWeekLabel = `${today.startOf("week").format("MMM D")} - ${today.endOf("week").format("MMM D YYYY")}`;
        expect(screen.getByText(expectedWeekLabel)).toBeInTheDocument();

        // Switch to Month tab and go to next month
        await user.click(screen.getByRole("tab", { name: "Month" }));
        expect(
            screen.getByText(today.format("MMMM YYYY"))
        ).toBeInTheDocument();

        await user.click(nextButton);
        expect(
            screen.getByText(nextMonthDate.format("MMMM YYYY"))
        ).toBeInTheDocument();
        expect(screen.getByText("Next month task")).toBeInTheDocument();
    });

    it("updates and deletes tasks directly from Calendar", async () => {
        const user = userEvent.setup();
        const secondTodayTask: Task = {
            ...tasks[0],
            id: 99,
            title: "Second today task",
        };
        mockedGetTasks.mockResolvedValueOnce([tasks[0], secondTodayTask]);
        mockedUpdateTaskStatus.mockResolvedValueOnce({
            ...tasks[0],
            status: "done",
        });
        mockedDeleteTask.mockResolvedValueOnce(undefined);

        render(<Calendar />);

        expect(await screen.findByText("Today task")).toBeInTheDocument();
        expect(screen.getByText("Second today task")).toBeInTheDocument();

        // Update status
        const statusInput = screen.getAllByRole("combobox", {
            name: /status/i,
        })[0];
        await user.click(statusInput);
        const listbox = await screen.findByRole("listbox");
        await user.click(within(listbox).getByText("Done"));

        await waitFor(() => {
            expect(mockedUpdateTaskStatus).toHaveBeenCalledWith(1, "done");
            expect(statusInput).toHaveTextContent("Done");
        });

        // Delete task
        await user.click(
            screen.getAllByRole("button", { name: /delete/i })[0]
        );
        const dialog = await screen.findByRole("dialog");
        await user.click(
            within(dialog).getByRole("button", { name: /^delete$/i })
        );

        await waitFor(() => {
            expect(mockedDeleteTask).toHaveBeenCalledWith(1);
            expect(screen.queryByText("Today task")).not.toBeInTheDocument();
            expect(screen.getByText("Second today task")).toBeInTheDocument();
        });
    });

    it("reports failed loading and offers a retry", async () => {
        mockedGetTasks.mockRejectedValueOnce(new Error("Network failure"));
        mockedGetTasks.mockResolvedValueOnce([]);
        const user = userEvent.setup();
        render(<Calendar />);
        expect(await screen.findByText("Could not refresh tasks.")).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "Retry" }));
        await waitFor(() => {
            expect(screen.queryByText("Could not refresh tasks.")).not.toBeInTheDocument();
        });
        expect(mockedGetTasks).toHaveBeenCalledTimes(2);
    });
});
