// Daily.co room creation via their REST API. Rooms are created with an
// expiration (`exp`) set a few hours after the scheduled interview time —
// this matters because Daily's free plan caps you at 5 simultaneously
// *available* (non-expired) rooms, not total rooms ever created. Auto-
// expiring rooms mean that cap is essentially never hit in practice, since
// old interview rooms clean themselves up.
//
// Unlike JaaS, no JWT signing is needed for a basic setup like this —
// Daily's own hosted "Prebuilt" UI can just be embedded directly at the
// room URL it returns.

const DAILY_API_URL = "https://api.daily.co/v1/rooms";

export function isDailyConfigured(): boolean {
  return Boolean(process.env.DAILY_API_KEY);
}

/**
 * Creates a Daily.co room for one specific interview. Returns the room's
 * full join URL, or null if Daily isn't configured or the request fails —
 * callers should handle null explicitly rather than assume this always
 * succeeds, since it's a real external API call.
 */
export async function createInterviewRoom(scheduledAt: Date): Promise<string | null> {
  const apiKey = process.env.DAILY_API_KEY;
  if (!apiKey) return null;

  // Expires 6 hours after the scheduled time — enough buffer for the
  // interview to run long, without leaving rooms open indefinitely.
  const expiresAt = Math.floor(scheduledAt.getTime() / 1000) + 6 * 60 * 60;

  try {
    const res = await fetch(DAILY_API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        privacy: "public", // anyone with the (unguessable, randomly-generated) URL can join — matches the same "obscurity, not auth" model the Jitsi setup used
        properties: {
          exp: expiresAt,
          enable_chat: true,
          enable_screenshare: true,
          eject_at_room_exp: true,
        },
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      console.error("Daily.co room creation failed:", await res.text());
      return null;
    }

    const data = await res.json();
    return data.url as string;
  } catch (err) {
    console.error("Daily.co room creation error:", err);
    return null;
  }
}
