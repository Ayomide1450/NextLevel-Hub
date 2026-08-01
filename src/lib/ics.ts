// Minimal RFC 5545 .ics generator plus a Google Calendar "render" deep link
// — no library needed for a single-VEVENT calendar file. Lines aren't
// folded at the 75-octet limit the spec technically requires, since every
// field here (title/description/URL) stays well short of that in practice;
// real calendar clients (Google/Outlook/Apple) all parse unfolded lines fine.

// No interview-duration field exists anywhere in the schema — this is the
// one default used both here and for the Google Calendar link, so the two
// stay in sync without a second constant to update.
export const DEFAULT_INTERVIEW_DURATION_MINUTES = 30;

function formatIcsDate(d: Date): string {
  return d.toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
}

function escapeIcsText(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

export function buildInterviewIcs({
  uid,
  title,
  description,
  location,
  start,
  durationMinutes = DEFAULT_INTERVIEW_DURATION_MINUTES,
}: {
  uid: string;
  title: string;
  description: string;
  location: string;
  start: Date;
  durationMinutes?: number;
}): string {
  const end = new Date(start.getTime() + durationMinutes * 60_000);
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//NextLevel Hub//Interview Scheduling//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${formatIcsDate(new Date())}`,
    `DTSTART:${formatIcsDate(start)}`,
    `DTEND:${formatIcsDate(end)}`,
    `SUMMARY:${escapeIcsText(title)}`,
    `DESCRIPTION:${escapeIcsText(description)}`,
    `LOCATION:${escapeIcsText(location)}`,
    `URL:${location}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.join("\r\n");
}

export function buildGoogleCalendarUrl({
  title,
  description,
  location,
  start,
  durationMinutes = DEFAULT_INTERVIEW_DURATION_MINUTES,
}: {
  title: string;
  description: string;
  location: string;
  start: Date;
  durationMinutes?: number;
}): string {
  const end = new Date(start.getTime() + durationMinutes * 60_000);
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: title,
    dates: `${formatIcsDate(start)}/${formatIcsDate(end)}`,
    details: description,
    location,
  });
  return `https://www.google.com/calendar/render?${params.toString()}`;
}
