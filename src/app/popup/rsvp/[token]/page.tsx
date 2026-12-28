import type { Metadata } from "next";
import { createAdminClient } from "@/lib/supabase/admin";
import { Ridgeline } from "@/components/brand/Ridgeline";
import { RsvpForm } from "@/components/popup/RsvpForm";
import { longDay, timeRange } from "@/lib/popup/park-email";
import { readRsvpToken } from "@/lib/popup/rsvp-token";
import { SERIES, type Series } from "@/lib/popup/series";

export const metadata: Metadata = {
  title: "Are you coming? | Wild Wanderers",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

type Day = { series: Series; starts_at: string; ends_at: string | null; organizations: { name: string } | null };

// The page behind "We'll be there" in a kids group's email. No account needed.
// Opening it answers nothing, so a mail scanner that follows links cannot RSVP
// for anyone. It shows the group, day and time only: never the park (that
// stays in the email), and never who the link belongs to.
export default async function RsvpPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const claim = readRsvpToken(token, process.env.UNSUBSCRIBE_SECRET ?? "");

  let day: Day | null = null;
  if (claim) {
    // Columns named on purpose: the park is never read here.
    const { data } = await createAdminClient()
      .from("popup_days")
      .select("series, starts_at, ends_at, organizations(name)")
      .eq("id", claim.dayId)
      .maybeSingle();
    day = data as unknown as Day | null;
  }
  const over = day ? new Date(day.ends_at ?? new Date(day.starts_at).getTime() + 3600_000).getTime() <= Date.now() : false;

  const card = "rounded-2xl border border-[color:var(--border-hair)] bg-card p-6 shadow-[var(--shadow-card)]";
  const heading = "font-[family-name:var(--font-display)] text-[20px] text-forest-deep";
  const copy = "mt-2 text-[15px] text-[color:var(--color-text)]";

  return (
    <main className="min-h-dvh bg-canvas">
      <header className="relative overflow-hidden bg-forest-deep px-safe-4 pb-16 pt-10 text-bone">
        <div className="mx-auto max-w-xl">
          <p className="eyebrow text-[color:var(--color-cream)]">{day?.organizations?.name ?? "Wild Wanderers"}</p>
          <h1 className="mt-2 font-[family-name:var(--font-display)] text-[28px] leading-tight">
            {day ? longDay(day.starts_at) : "Are you coming?"}
          </h1>
          {day ? (
            <p className="mt-2 text-[15px] text-bone/85">
              {SERIES[day.series].label}, {timeRange(day.starts_at, day.ends_at)}
            </p>
          ) : null}
        </div>
        <Ridgeline className="absolute inset-x-0 bottom-0 h-14 w-full" />
      </header>

      <div className="mx-auto max-w-xl px-safe-4 py-6">
        {token === "test" ? (
          <div className={card}>
            <p className={heading}>This was a test email.</p>
            <p className={copy}>In the real one, this button opens each family&apos;s own page to say how many kids are coming.</p>
          </div>
        ) : !day ? (
          <div className={card}>
            <p className={heading}>This link did not work.</p>
            <p className={copy}>Open it again from your email, or reply to that email and say you are coming.</p>
          </div>
        ) : over ? (
          <div className={card}>
            <p className={heading}>This one has already happened.</p>
            <p className={copy}>The next park comes by email.</p>
          </div>
        ) : (
          <RsvpForm token={token} />
        )}
      </div>
    </main>
  );
}
