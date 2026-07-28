/** The isobar mark: three stacked pressure lines. Spec §4A.1. */
export default function Mark({ size = 16, className = "text-amber" }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      className={className}
      aria-hidden="true"
    >
      <path d="M1 12 Q8 6 15 12" />
      <path d="M1 8 Q8 2 15 8" opacity={0.55} />
      <path d="M1 16 Q8 10 15 16" opacity={0.3} />
    </svg>
  );
}

export function Wordmark({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <span className="inline-flex items-center">
      <Mark size={16} />
      {!collapsed && (
        <span className="ml-2.5 font-sans font-bold text-[1.0625rem] tracking-[0.06em] wide text-vellum">
          ISOBAR
        </span>
      )}
    </span>
  );
}
