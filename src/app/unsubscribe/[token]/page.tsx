import type { Metadata } from "next";
import { createAdminClient } from "@/lib/supabase/admin";
import { Ridgeline } from "@/components/brand/Ridgeline";
import { readUnsubscribeToken } from "@/lib/messaging/unsubscribe-token";
import { confirmUnsubscribe } from "@/lib/messaging/unsubscribe-action";

export const metadata: Metadata = {
  title: "Unsubscribe | Wild Wanderers",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

// The page behind the Unsubscribe link in every email footer. No account
// needed. Opening the link changes nothing: the person confirms with one tap,
// so a mail scanner that follows links cannot unsubscribe anyone. The page
// shows only the address the link was sent to.
export default async function UnsubscribePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ done?: string; error?: string }>;
}) {
  const { token: rawToken } = await params;
  const { done, error } = await searchParams;
  // A mangled link decodes to nothing and lands on "This link did not work".
  let token = "";
  try {
    token = decodeURIComponent(rawToken);
  } catch {
    token = "";
  }
  const claim = token ? readUnsubscribeToken(token, process.env.UNSUBSCRIBE_SECRET ?? "") : null;

  let orgName = "Wild Wanderers";
  let already = false;
  if (claim) {
    const admin = createAdminClient();
    const [{ data: org }, { data: row }] = await Promise.all([
      admin.from("organizations").select("name").eq("id", claim.orgId).maybeSingle(),
      admin.from("email_unsubscribes").select("id").eq("org_id", claim.orgId).eq("email", claim.email).maybeSingle(),
    ]);
    orgName = (org as { name: string } | null)?.name || orgName;
    already = !!row;
  }

  const card = "rounded-2xl border border-[color:var(--border-hair)] bg-card p-6 shadow-[var(--shadow-card)]";
  const heading = "font-[family-name:var(--font-display)] text-[20px] text-forest-deep";
  const copy = "mt-2 text-[15px] text-[color:var(--color-text)]";

  return (
    <main className="min-h-dvh bg-canvas">
      <header className="relative overflow-hidden bg-forest-deep px-safe-4 pb-16 pt-10 text-bone">
        <div className="mx-auto max-w-xl">
          <p className="eyebrow text-[color:var(--color-cream)]">{orgName}</p>
          <h1 className="mt-2 font-[family-name:var(--font-display)] text-[28px] leading-tight">Email preferences</h1>
        </div>
        <Ridgeline className="absolute inset-x-0 bottom-0 h-14 w-full" />
      </header>

      <div className="mx-auto max-w-xl px-safe-4 py-6">
        {!claim ? (
          <div className={card}>
            <p className={heading}>This link did not work.</p>
            <p className={copy}>
              Open the Unsubscribe link from your most recent email, or reply to that email and ask to be taken off the
              list.
            </p>
          </div>
        ) : already || done ? (
          <div className={card}>
            <p className={heading}>You are off the list.</p>
            <p className={copy}>
              {claim.email} will not get any more emails from {orgName}. Changed your mind? Reply to any earlier email
              and ask to be added back.
            </p>
          </div>
        ) : (
          <form action={confirmUnsubscribe} className={card}>
            <input type="hidden" name="token" value={token} />
            <p className={heading}>Stop emails from {orgName}?</p>
            <p className={copy}>We will stop sending to {claim.email}.</p>
            {error ? (
              <p className="mt-3 text-[14px] text-[color:var(--color-state-error)]">
                That did not save. Try once more.
              </p>
            ) : null}
            <button
              type="submit"
              className="mt-5 inline-flex h-12 w-full items-center justify-center rounded-full bg-amber px-6 text-[15px] font-semibold text-[#23170c] transition-colors hover:bg-amber-deep"
            >
              Unsubscribe
            </button>
          </form>
        )}
      </div>
    </main>
  );
}
