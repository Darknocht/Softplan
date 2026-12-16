import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import dayjs, { type Dayjs } from "dayjs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createTask } from "../api";
import TaskForm from "../components/TaskForm";

vi.mock("../api", () => ({
    createTask: vi.fn(),
}));

interface MockPickerProps {
    label: string;
    value: Dayjs | null;
    open: boolean;
    onOpen: () => void;
    onClose: () => void;
    onChange: (value: Dayjs | null) => void;
    slotProps?: {
        textField?: {
            onClick?: () => void;
        };
    };
}

vi.mock("@mui/x-date-pickers/DatePicker", () => ({
    DatePicker: ({
        label,
        value,
        open,
        onOpen,
        onClose,
        onChange,
        slotProps,
    }: MockPickerProps) => (
        <div data-testid="mock-date-picker" data-open={String(open)}>
            <input
                aria-label={label}
                readOnly
                value={value ? value.format("YYYY-MM-DD") : ""}
                onClick={() => slotProps?.textField?.onClick?.()}
            />
            <button type="button" onClick={onOpen}>
                Open Date
            </button>
            <button type="button" onClick={onClose}>
                Close Date
            </button>
            <button
                type="button"
                onClick={() => onChange(dayjs("2026-12-25"))}
            >
                Select Date
            </button>
            <button type="button" onClick={() => onChange(null)}>
                Clear Date
            </button>
        </div>
    ),
}));

vi.mock("@mui/x-date-pickers/TimePicker", () => ({
    TimePicker: ({
        label,
        value,
        open,
        onOpen,
        onClose,
        onChange,
        slotProps,
    }: MockPickerProps) => (
        <div data-testid="mock-time-picker" data-open={String(open)}>
            <input
                aria-label={label}
                readOnly
                value={value ? value.format("HH:mm") : ""}
                onClick={() => slotProps?.textField?.onClick?.()}
            />
            <button type="button" onClick={onOpen}>
                Open Time
            </button>
            <button type="button" onClick={onClose}>
                Close Time
            </button>
            <button
                type="button"
                onClick={() => onChange(dayjs("16:45", "HH:mm"))}
            >
                Select Time
            </button>
            <button type="button" onClick={() => onChange(null)}>
                Clear Time
            </button>
        </div>
    ),
}));

const mockedCreateTask = vi.mocked(createTask);

describe("TaskForm", () => {
    beforeEach(() => {
        mockedCreateTask.mockReset();
    });

    it("opens and closes the create task dialog via Close button and Escape", async () => {
        const user = userEvent.setup();
        render(<TaskForm onTaskCreated={vi.fn()} />);

        await user.click(screen.getByRole("button", { name: /^task$/i }));
        expect(
            screen.getByRole("heading", { name: /create a task/i })
        ).toBeInTheDocument();

        await user.click(screen.getByRole("button", { name: /close$/i }));
        await waitFor(() => {
            expect(
                screen.queryByRole("heading", { name: /create a task/i })
            ).not.toBeInTheDocument();
        });

        await user.click(screen.getByRole("button", { name: /^task$/i }));
        expect(
            screen.getByRole("heading", { name: /create a task/i })
        ).toBeInTheDocument();

        await user.keyboard("{Escape}");
        await waitFor(() => {
            expect(
                screen.queryByRole("heading", { name: /create a task/i })
            ).not.toBeInTheDocument();
        });
    });

    it("validates title, description, date, and time and blocks invalid submit", async () => {
        const user = userEvent.setup();
        render(<TaskForm onTaskCreated={vi.fn()} />);

        await user.click(screen.getByRole("button", { name: /^task$/i }));

        const createButton = screen.getByRole("button", { name: /create$/i });
        expect(createButton).toBeDisabled();
        expect(
            screen.getByText(/mandatory title with max 100 characters/i)
        ).toBeInTheDocument();

        // Direct form submission with validation errors should be ignored
        const form = createButton.closest("form")!;
        fireEvent.submit(form);
        expect(mockedCreateTask).not.toHaveBeenCalled();

        // Title > 100 chars still invalid
        fireEvent.change(screen.getByLabelText(/title/i), {
            target: { value: "a".repeat(101) },
        });
        expect(createButton).toBeDisabled();

        // Valid title, invalid description (<script>)
        fireEvent.change(screen.getByLabelText(/title/i), {
            target: { value: "Valid title" },
        });
        fireEvent.change(screen.getByLabelText(/description/i), {
            target: { value: "<script>alert(1)</script>" },
        });
        expect(
            screen.getByText(/description max 500 characters and no js-code/i)
        ).toBeInTheDocument();
        expect(createButton).toBeDisabled();

        // Clear description and test null date/time
        fireEvent.change(screen.getByLabelText(/description/i), {
            target: { value: "" },
        });
        expect(createButton).toBeEnabled();

        await user.click(screen.getByRole("button", { name: "Clear Date" }));
        expect(createButton).toBeDisabled();
        await user.click(screen.getByRole("button", { name: "Select Date" }));
        expect(createButton).toBeEnabled();

        await user.click(screen.getByRole("button", { name: "Clear Time" }));
        expect(createButton).toBeDisabled();
        await user.click(screen.getByRole("button", { name: "Select Time" }));
        expect(createButton).toBeEnabled();
    });

    it("handles picker open/close triggers, sanitizes input, creates task, and resets form", async () => {
        const user = userEvent.setup();
        const onTaskCreated = vi.fn();
        mockedCreateTask.mockResolvedValueOnce({
            id: 10,
            title: "Clean Title",
            description: "Clean Desc",
            status: "done",
            date: dayjs("2026-12-25"),
            time: dayjs("16:45", "HH:mm"),
        });

        render(<TaskForm onTaskCreated={onTaskCreated} />);

        await user.click(screen.getByRole("button", { name: /^task$/i }));

        // Exercise picker open/click/close handlers
        await user.click(screen.getByLabelText("Date"));
        expect(screen.getByTestId("mock-date-picker")).toHaveAttribute(
            "data-open",
            "true"
        );
        await user.click(screen.getByRole("button", { name: "Close Date" }));
        expect(screen.getByTestId("mock-date-picker")).toHaveAttribute(
            "data-open",
            "false"
        );
        await user.click(screen.getByRole("button", { name: "Open Date" }));
        expect(screen.getByTestId("mock-date-picker")).toHaveAttribute(
            "data-open",
            "true"
        );
        await user.click(screen.getByRole("button", { name: "Select Date" }));

        await user.click(screen.getByLabelText("Time"));
        expect(screen.getByTestId("mock-time-picker")).toHaveAttribute(
            "data-open",
            "true"
        );
        await user.click(screen.getByRole("button", { name: "Close Time" }));
        expect(screen.getByTestId("mock-time-picker")).toHaveAttribute(
            "data-open",
            "false"
        );
        await user.click(screen.getByRole("button", { name: "Open Time" }));
        expect(screen.getByTestId("mock-time-picker")).toHaveAttribute(
            "data-open",
            "true"
        );
        await user.click(screen.getByRole("button", { name: "Select Time" }));

        fireEvent.change(screen.getByLabelText(/title/i), {
            target: { value: "<b>Clean Title</b>" },
        });
        fireEvent.change(screen.getByLabelText(/description/i), {
            target: { value: "<i>Clean Desc</i>" },
        });

        await user.click(screen.getByRole("combobox", { name: /status/i }));
        const listbox = await screen.findByRole("listbox");
        await user.click(within(listbox).getByText("Done"));

        await user.click(screen.getByRole("button", { name: /create$/i }));

        await waitFor(() => {
            expect(mockedCreateTask).toHaveBeenCalledTimes(1);
            expect(onTaskCreated).toHaveBeenCalledTimes(1);
            expect(
                screen.queryByRole("heading", { name: /create a task/i })
            ).not.toBeInTheDocument();
        });

        const submitted = mockedCreateTask.mock.calls[0][0];
        expect(submitted.title).toBe("Clean Title");
        expect(submitted.description).toBe("Clean Desc");
        expect(submitted.status).toBe("done");
        expect(submitted.date?.format("YYYY-MM-DD")).toBe("2026-12-25");
        expect(submitted.time?.format("HH:mm")).toBe("16:45");
    });
});
