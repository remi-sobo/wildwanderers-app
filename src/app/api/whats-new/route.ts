import { NextResponse } from "next/server";
import { getSessionProfile } from "@/lib/auth/get-profile";
import { BUILD, notesFor, type LiveVersion } from "@/lib/whats-new/notes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The version that is live now and the notes this person may read
// (specs/whats-new.md). An open page asks, to learn that it is running older
// code. Owner and coaches only; reads no records beyond their own profile.
export async function GET() {
  const session = await getSessionProfile();
  const role = session?.profile?.role;
  if (role !== "owner" && role !== "coach") {
    return NextResponse.json({ error: "Not allowed" }, { status: session ? 403 : 401 });
  }
  const body: LiveVersion = { build: BUILD, notes: notesFor(role) };
  return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
}
