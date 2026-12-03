import { describe, expect, it } from "vitest";
import {
  SEEN_LIMIT,
  badgeLabel,
  isAgentAway,
  shouldAlertForNotification,
  toastDescription,
} from "./assignment-alert";

const ME = "user-1";
const base = {
  id: "n1",
  type: "conversation_assigned" as const,
  user_id: ME,
  conversation_id: "c1",
};

describe("shouldAlertForNotification", () => {
  it("alerts for an unread assignment addressed to me", () => {
    expect(shouldAlertForNotification(base, ME, new Set())).toBe(true);
  });

  it("ignores other recipients, read rows and missing ids", () => {
    expect(shouldAlertForNotification({ ...base, user_id: "other" }, ME, new Set())).toBe(false);
    expect(shouldAlertForNotification({ ...base, read_at: "2026-11-23T10:00:00Z" }, ME, new Set())).toBe(false);
    expect(shouldAlertForNotification({ ...base, id: undefined }, ME, new Set())).toBe(false);
    expect(shouldAlertForNotification(null, ME, new Set())).toBe(false);
  });

  it("ignores other notification types", () => {
    const n = { ...base, type: "something_else" as unknown as "conversation_assigned" };
    expect(shouldAlertForNotification(n, ME, new Set())).toBe(false);
  });

  it("dedupes a replayed INSERT", () => {
    const seen = new Set<string>();
    expect(shouldAlertForNotification(base, ME, seen)).toBe(true);
    expect(shouldAlertForNotification(base, ME, seen)).toBe(false);
  });

  it("keeps the dedupe set bounded", () => {
    const seen = new Set<string>();
    for (let i = 0; i < SEEN_LIMIT + 50; i++) {
      shouldAlertForNotification({ ...base, id: `n${i}` }, ME, seen);
    }
    expect(seen.size).toBe(SEEN_LIMIT);
    expect(seen.has(`n${SEEN_LIMIT + 49}`)).toBe(true);
    expect(seen.has("n0")).toBe(false);
  });
});

describe("isAgentAway", () => {
  it("is away when hidden or unfocused", () => {
    expect(isAgentAway({ visibilityState: "hidden", hasFocus: () => false })).toBe(true);
    expect(isAgentAway({ visibilityState: "visible", hasFocus: () => false })).toBe(true);
    expect(isAgentAway({ visibilityState: "visible", hasFocus: () => true })).toBe(false);
  });
});

describe("badgeLabel", () => {
  it("caps at 9+", () => {
    expect(badgeLabel(0)).toBe("");
    expect(badgeLabel(3)).toBe("3");
    expect(badgeLabel(12)).toBe("9+");
  });
});

describe("toastDescription", () => {
  const more = (n: number) => `(+${n} more)`;
  it("uses the body, or the fallback when empty", () => {
    expect(toastDescription("Bot assigned you X", "fb", 0, more)).toBe("Bot assigned you X");
    expect(toastDescription("  ", "fb", 0, more)).toBe("fb");
    expect(toastDescription(undefined, "fb", 0, more)).toBe("fb");
  });
  it("appends the pile-up count", () => {
    expect(toastDescription("Body", "fb", 2, more)).toBe("Body (+2 more)");
  });
});
