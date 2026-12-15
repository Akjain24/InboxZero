import { describe, expect, it } from "vitest";
import { INITIAL_AGE_SAMPLE_EMAILS } from "@/data/sampleAgeEmails";
import {
  applyAgeActionToSample,
  buildAgeFilterQuery,
  matchesAgeFilterAction,
  parseOlderThanDays,
  summarizeAgeBuckets,
} from "./ageFilterPlan";

describe("parseOlderThanDays", () => {
  it("accepts positive integers up to 3650", () => {
    expect(parseOlderThanDays("30")).toEqual({ ok: true, days: 30 });
    expect(parseOlderThanDays(" 365 ")).toEqual({ ok: true, days: 365 });
  });

  it("rejects zero, negative, non-numeric, and oversized values", () => {
    expect(parseOlderThanDays("")).toMatchObject({ ok: false });
    expect(parseOlderThanDays("0")).toMatchObject({ ok: false });
    expect(parseOlderThanDays("-10")).toMatchObject({ ok: false });
    expect(parseOlderThanDays("90d")).toMatchObject({ ok: false });
    expect(parseOlderThanDays("9999")).toMatchObject({ ok: false });
  });
});

describe("buildAgeFilterQuery", () => {
  it("matches Java AgeCleanAction.buildQuery syntax", () => {
    expect(
      buildAgeFilterQuery({ olderThanDays: 90, action: "MARK_READ", excludeStarred: false })
    ).toBe("older_than:90d is:unread");

    expect(
      buildAgeFilterQuery({ olderThanDays: 180, action: "ARCHIVE", excludeStarred: false })
    ).toBe("older_than:180d in:inbox");

    expect(
      buildAgeFilterQuery({ olderThanDays: 365, action: "TRASH", excludeStarred: false })
    ).toBe("older_than:365d");
  });

  it("appends -is:starred when excludeStarred is enabled", () => {
    expect(
      buildAgeFilterQuery({ olderThanDays: 90, action: "MARK_READ", excludeStarred: true })
    ).toBe("older_than:90d is:unread -is:starred");

    expect(
      buildAgeFilterQuery({ olderThanDays: 365, action: "TRASH", excludeStarred: true })
    ).toBe("older_than:365d -is:starred");
  });
});

describe("age matching and bucket execution", () => {
  it("respects age threshold, starred guard, and action preconditions", () => {
    const youngEmail = INITIAL_AGE_SAMPLE_EMAILS.find((e) => e.id === "age-14d-github")!;
    expect(matchesAgeFilterAction(youngEmail, 30, "MARK_READ", true)).toBe(false);

    const starredOld = INITIAL_AGE_SAMPLE_EMAILS.find((e) => e.id === "age-410d-bank")!;
    expect(starredOld.starred).toBe(true);
    expect(matchesAgeFilterAction(starredOld, 90, "TRASH", true)).toBe(false);
    expect(matchesAgeFilterAction(starredOld, 90, "TRASH", false)).toBe(true);
  });

  it("produces monotonically non-increasing preset counts as threshold rises", () => {
    const summary = summarizeAgeBuckets(INITIAL_AGE_SAMPLE_EMAILS, "TRASH", true);
    expect(summary.map((s) => s.days)).toEqual([30, 90, 180, 365]);
    for (let i = 1; i < summary.length; i += 1) {
      expect(summary[i].matchingCount).toBeLessThanOrEqual(summary[i - 1].matchingCount);
    }
  });

  it("only modifies emails strictly older than the threshold", () => {
    const res = applyAgeActionToSample(INITIAL_AGE_SAMPLE_EMAILS, 180, "MARK_READ", true);
    expect(res.affectedSampleCount).toBe(2);
    expect(res.affectedMailboxCount).toBe(1120 + 1680);

    const untouched = res.updated.find((e) => e.id === "age-164d-vercel")!;
    expect(untouched.unread).toBe(true);

    const cleared = res.updated.find((e) => e.id === "age-290d-jira")!;
    expect(cleared.unread).toBe(false);
  });
});
