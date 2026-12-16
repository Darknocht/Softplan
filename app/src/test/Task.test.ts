import dayjs from "dayjs";
import { describe, expect, it } from "vitest";
import "../Task";
import type { Task } from "../Task";

describe("Task module", () => {
    it("extends dayjs with customParseFormat for Task time parsing", () => {
        const parsedTime = dayjs("14:30", "HH:mm", true);
        expect(parsedTime.isValid()).toBe(true);
        expect(parsedTime.format("HH:mm")).toBe("14:30");

        const sampleTask: Task = {
            id: 1,
            title: "Sample",
            description: "Desc",
            status: "todo",
            date: dayjs("2026-12-20", "YYYY-MM-DD", true),
            time: parsedTime,
        };
        expect(sampleTask.date?.isValid()).toBe(true);
    });
});
