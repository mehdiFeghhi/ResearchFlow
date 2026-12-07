import { describe, expect, it } from "vitest";
import {
  JOURNEY_COLOR_KEYS,
  JOURNEY_ENTITY_TYPES,
  JOURNEY_NODE_STATUSES,
  canCreateJourneyPath,
  canEditJourneyPath,
  canViewJourney,
  isJourneyColorKey,
  isJourneyEntityType,
  isJourneyNodeStatus,
  nextJourneyColorKey,
  normalizeJourneyPathName
} from "../src/journey";

describe("journey domain helpers", () => {
  it("accepts only the approved entity kinds and node states", () => {
    for (const type of JOURNEY_ENTITY_TYPES) expect(isJourneyEntityType(type)).toBe(true);
    expect(isJourneyEntityType("PROJECT")).toBe(false);
    for (const status of JOURNEY_NODE_STATUSES) expect(isJourneyNodeStatus(status)).toBe(true);
    expect(isJourneyNodeStatus("TODO")).toBe(false);
    for (const key of JOURNEY_COLOR_KEYS) expect(isJourneyColorKey(key)).toBe(true);
    expect(isJourneyColorKey("#ff0000")).toBe(false);
  });

  it("assigns the first unused palette key deterministically", () => {
    expect(nextJourneyColorKey([])).toBe("indigo");
    expect(nextJourneyColorKey(["indigo"])).toBe("teal");
    expect(nextJourneyColorKey(["teal", "rose"])).toBe("indigo");
    expect(nextJourneyColorKey(["indigo", "teal", "rose", "amber"])).toBe("violet");
  });

  it("cycles a bounded palette instead of generating arbitrary colors", () => {
    const all = [...JOURNEY_COLOR_KEYS];
    expect(JOURNEY_COLOR_KEYS).toContain(nextJourneyColorKey(all));
    expect(nextJourneyColorKey([...all, "indigo"])).toBe("teal");
  });

  it("keeps path editing owner-only and read-only in archived workspaces", () => {
    expect(canViewJourney("member")).toBe(true);
    expect(canViewJourney(null)).toBe(false);
    expect(canCreateJourneyPath("member")).toBe(true);
    expect(canCreateJourneyPath(null)).toBe(false);
    expect(canEditJourneyPath("owner", true, true)).toBe(true);
    expect(canEditJourneyPath("owner", false, true)).toBe(false);
    expect(canEditJourneyPath("admin", true, false)).toBe(false);
    expect(canEditJourneyPath(null, true, true)).toBe(false);
  });

  it("normalizes whitespace and trims path names", () => {
    expect(normalizeJourneyPathName("  My   reading \n path ")).toBe("My reading path");
  });
});
