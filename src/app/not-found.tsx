import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-canvas px-6 text-center">
      <p className="eyebrow text-bark">Page not found</p>
      <h1 className="mt-4 font-[family-name:var(--font-display)] text-[36px] leading-tight text-forest-deep">
        We can&apos;t find that page.
      </h1>
      <p className="mt-3 max-w-sm text-[14.5px] leading-[1.55] text-[color:var(--color-text-muted)]">
        It may have moved, or the link may be wrong.
      </p>
      <Link
        href="/"
        className="ww-link mt-6 text-sm font-semibold text-forest"
      >
        Back to Wild Wanderers
      </Link>
    </main>
  );
}
