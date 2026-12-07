import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { MovementImport } from "@/components/coach/MovementImport";

// The CSV bulk import for the clip library. The coach layout guards the route;
// every import action re-checks the caller.
export default function ImportMovementsPage() {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <Link
          href="/fitness/movements"
          className="inline-flex items-center gap-1 text-[13px] font-medium text-[color:var(--color-text-muted)] transition-colors hover:text-forest max-md:min-h-[44px]"
        >
          <ChevronLeft size={16} aria-hidden="true" />
          Movements
        </Link>
        <h1 className="mt-3 font-[family-name:var(--font-display)] text-[28px] leading-tight text-forest-deep">
          Import a list of movements
        </h1>
        <p className="mt-1 max-w-2xl text-[14px] leading-[1.55] text-[color:var(--color-text-muted)]">
          Load many movements at once from a CSV file, with their clips. You see what will
          happen to every row before anything is saved.
        </p>
      </div>
      <MovementImport />
    </div>
  );
}
