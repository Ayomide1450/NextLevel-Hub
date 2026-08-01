import { describe, it, expect } from "vitest";
import { buildInterviewIcs, buildGoogleCalendarUrl, DEFAULT_INTERVIEW_DURATION_MINUTES } from "@/lib/ics";

const start = new Date("2026-09-01T14:00:00.000Z");

describe("buildInterviewIcs", () => {
  it("produces a valid VCALENDAR/VEVENT block with CRLF line endings", () => {
    const ics = buildInterviewIcs({
      uid: "abc123@nextlevelhub.xyz",
      title: "Interview: Backend Engineer at Acme",
      description: "Join here: https://example.daily.co/room",
      location: "https://example.daily.co/room",
      start,
    });

    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("BEGIN:VEVENT\r\n");
    expect(ics).toContain("UID:abc123@nextlevelhub.xyz");
    expect(ics).toContain("DTSTART:20260901T140000Z");
    // Default 30-minute duration -> DTEND 14:30
    expect(ics).toContain("DTEND:20260901T143000Z");
    expect(ics).toContain("SUMMARY:Interview: Backend Engineer at Acme");
    expect(ics.trim().endsWith("END:VCALENDAR")).toBe(true);
  });

  it("escapes commas, semicolons, and newlines in text fields", () => {
    const ics = buildInterviewIcs({
      uid: "x@y",
      title: "Round 2; Final, decision\ncall",
      description: "n/a",
      location: "n/a",
      start,
    });
    expect(ics).toContain("SUMMARY:Round 2\\; Final\\, decision\\ncall");
  });

  it("respects a custom duration", () => {
    const ics = buildInterviewIcs({ uid: "x@y", title: "t", description: "d", location: "l", start, durationMinutes: 60 });
    expect(ics).toContain("DTEND:20260901T150000Z");
  });
});

describe("buildGoogleCalendarUrl", () => {
  it("builds a render URL with the default 30-minute duration", () => {
    const url = buildGoogleCalendarUrl({ title: "Interview", description: "d", location: "https://example.com", start });
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe("https://www.google.com/calendar/render");
    expect(parsed.searchParams.get("action")).toBe("TEMPLATE");
    expect(parsed.searchParams.get("dates")).toBe("20260901T140000Z/20260901T143000Z");
    expect(DEFAULT_INTERVIEW_DURATION_MINUTES).toBe(30);
  });
});
