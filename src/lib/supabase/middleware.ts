import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// Paths reachable without a session. The inquiry alert endpoint is called
// server-to-server by the marketing site and checks its own shared secret.
// The pop-up waiver page is opened from a QR by guests with no account.
// The messaging routes each carry their own proof: the cron its secret, the
// Resend webhook its signature, the unsubscribe and RSVP pages their signed
// links.
const PUBLIC_PREFIXES = [
  "/login",
  "/forgot-password",
  "/auth",
  "/api/inquiries/alert",
  "/popup/sign",
  "/popup/rsvp",
  "/api/cron/messages",
  "/api/webhooks/resend",
  "/unsubscribe",
];

function isPublic(pathname: string) {
  return PUBLIC_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

// Refreshes the Supabase session on every request and steers users to the
// right side of the auth line. Role-based routing to the coach and client
// shells lands with those surfaces in a later Ring 0 commit.
export async function updateSession(request: NextRequest) {
  let response = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet: { name: string; value: string; options?: CookieOptions }[]) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );
          response = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  // Do not run code between createServerClient and getUser: it keeps the
  // session fresh and avoids hard-to-debug sign-out bugs.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;

  if (!user && !isPublic(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    return NextResponse.redirect(url);
  }

  if (user && pathname === "/login") {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    return NextResponse.redirect(url);
  }

  return response;
}
