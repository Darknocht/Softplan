import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { About } from "../pages/About";

describe("About page", () => {
    it("renders all information cards", () => {
        render(<About />);

        expect(screen.getByText("Main Information")).toBeInTheDocument();
        expect(screen.getByText(/Politechnika/i)).toBeInTheDocument();

        expect(screen.getByText("Technologies")).toBeInTheDocument();
        expect(
            screen.getByText(/React\.js with TypeScript/i)
        ).toBeInTheDocument();

        expect(screen.getByText("Contact")).toBeInTheDocument();
        expect(screen.getByText(/darknocht@gmail\.com/i)).toBeInTheDocument();
        expect(
            screen.getByText(/moelgendy2000@gmail\.com/i)
        ).toBeInTheDocument();
    });
});
