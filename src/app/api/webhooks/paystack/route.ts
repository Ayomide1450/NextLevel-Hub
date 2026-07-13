import { NextResponse } from "next/server";

// Paystack subscription webhook handler
// See Document 06 (API Documentation) for the full request/response contract.

export async function GET(request: Request) {
  return NextResponse.json({ message: "Not implemented yet" }, { status: 501 });
}

export async function POST(request: Request) {
  return NextResponse.json({ message: "Not implemented yet" }, { status: 501 });
}
