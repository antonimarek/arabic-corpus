import { AYN } from "@/lib/icon-shapes";

/**
 * The app icon, alive: its star is two overlapping squares, so turning them
 * against each other folds it into one square and out again (globals.css).
 * Takes the text colour; `--star-letter` colours the letter.
 */
export function LoadingStar({ size = 72 }: { size?: number }) {
  return (
    <span className="star" style={{ width: size, height: size }} aria-hidden="true">
      <span />
      <span />
      {/* Below this the letter is only a smudge. */}
      {size >= 32 ? (
        <svg viewBox="-100 -100 200 200">
          <path d={AYN} transform="translate(1 0) scale(1.05)" />
        </svg>
      ) : null}
    </span>
  );
}

/** A small star next to a line such as "Loading text…". */
export function LoadingLine({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <p
      role="status"
      className={`flex items-center gap-2.5 text-sm text-[var(--ink-muted)] ${className}`}
    >
      <span className="flex text-[var(--accent)]">
        <LoadingStar size={18} />
      </span>
      {children}
    </p>
  );
}
