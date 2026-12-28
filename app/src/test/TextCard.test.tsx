import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { TextCard } from "../components/TextCard";

describe("TextCard", () => {
    it("renders the title and multiline description", () => {
        render(
            <TextCard
                title="About PlanBox"
                description={"First line\nSecond line"}
            />
        );

        expect(screen.getByText("About PlanBox")).toBeInTheDocument();
        expect(screen.getByText(/First line/)).toHaveTextContent(
            "First line Second line"
        );
        expect(screen.getByRole("listitem")).toBeInTheDocument();
    });
});
