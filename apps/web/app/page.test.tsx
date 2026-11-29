import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import Home from "./page";

describe("Home (Phase 1 placeholder)", () => {
  it("states the real project status and does not claim Google is connected", () => {
    render(<Home />);
    expect(screen.getByRole("heading", { name: "Acadely" })).toBeDefined();
    expect(screen.getByText(/No Google account can be connected yet/)).toBeDefined();
  });

  it("links the only action to the real health endpoint", () => {
    render(<Home />);
    expect(screen.getByRole("link", { name: "View service health" }).getAttribute("href")).toBe(
      "/api/health",
    );
  });
});
