import { NextResponse } from "next/server";
import { getVerifiedAdmin } from "@/lib/admin-session";
import { generateOpportunityImage, isStorageConfigured } from "@/lib/supabase";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

// Image generation genuinely takes longer than Vercel's Hobby-plan default
// function timeout (well under 30s) — without this, Vercel kills the
// function before our own 25-second Cloudflare timeout ever gets a chance
// to fire. 60 is the maximum allowed on Hobby without upgrading to Fluid
// Compute/Pro.
export const maxDuration = 60;

// POST /api/admin/generate-opportunity-image — { title, organization, category? }
// Returns a ready-to-use imageUrl, generated via Cloudflare Workers AI and
// re-hosted in our own storage. Admin-only: image generation is cheap but
// not free of abuse potential (someone could hammer this to generate junk).
export async function POST(request: Request) {
  const admin = await getVerifiedAdmin();
  if (!admin)
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const ip = getClientIp(request);
  const { allowed } = await checkRateLimit(
    `generate-opp-image:${ip}`,
    10,
    60 * 60 * 1000
  );
  if (!allowed)
    return NextResponse.json(
      { error: "Too many image generations — please wait a bit." },
      { status: 429 }
    );

  if (!isStorageConfigured()) {
    return NextResponse.json(
      { error: "Storage isn't configured — can't save the generated image." },
      { status: 503 }
    );
  }
  if (!process.env.CLOUDFLARE_API_TOKEN || !process.env.CLOUDFLARE_ACCOUNT_ID) {
    return NextResponse.json(
      {
        error:
          "AI image generation isn't configured yet (missing CLOUDFLARE_API_TOKEN / CLOUDFLARE_ACCOUNT_ID).",
      },
      { status: 503 }
    );
  }

  const { title, organization, category } = await request.json();
  if (!title || !organization) {
    return NextResponse.json(
      {
        error: "Title and organization are both required to generate an image.",
      },
      { status: 400 }
    );
  }

  try {
    const imageUrl = await generateOpportunityImage(
      title,
      organization,
      category
    );
    return NextResponse.json({ imageUrl });
  } catch (err) {
    console.error("Opportunity image generation error:", err);
    return NextResponse.json(
      {
        error:
          "Couldn't generate an image right now — please try again, or paste a direct image URL instead.",
      },
      { status: 502 }
    );
  }
}
