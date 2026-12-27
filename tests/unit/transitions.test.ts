import { describe, expect, it } from "vitest";
import { assertCompetitionTransition, assertStatusTransition } from "@/lib/validation";

describe("competition state machine", () => {
  it("allows the happy path", () => {
    assertCompetitionTransition("DRAFT", "QUEUED");
    assertCompetitionTransition("QUEUED", "PREPARING");
    assertCompetitionTransition("PREPARING", "RUNNING");
    assertCompetitionTransition("RUNNING", "EVALUATING");
    assertCompetitionTransition("EVALUATING", "COMPLETED");
  });
  it("rejects skipping states and resurrecting terminal states", () => {
    expect(() => assertCompetitionTransition("DRAFT", "COMPLETED")).toThrow(/Invalid competition transition/);
    expect(() => assertCompetitionTransition("COMPLETED", "RUNNING")).toThrow();
    expect(() => assertCompetitionTransition("FAILED", "QUEUED")).toThrow();
  });
  it("allows cancellation before completion", () => {
    assertCompetitionTransition("RUNNING", "CANCELLED");
    assertStatusTransition("RUNNING", "TIMEOUT", "Participant");
    expect(() => assertStatusTransition("SCORED", "RUNNING", "Participant")).toThrow();
  });
});
