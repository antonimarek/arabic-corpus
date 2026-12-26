import { LoadingStar } from "@/components/loading-star";

/** Instant placeholder shown by route `loading.tsx` files while a tab streams in. */
export function PageSkeleton() {
  return (
    <section
      className="flex min-h-[55dvh] items-center justify-center text-[var(--accent)]"
      aria-busy="true"
      aria-live="polite"
    >
      <span className="sr-only">Loading…</span>
      <LoadingStar />
    </section>
  );
}
