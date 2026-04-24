export interface ProgressBarProps {
  fraction: number;
  label?: string;
}

export function ProgressBar({ fraction, label }: ProgressBarProps) {
  const clamped = Math.max(0, Math.min(1, fraction));
  return (
    <div className="relative h-4 w-full overflow-hidden rounded border border-border bg-progressBg">
      <div
        className="h-full bg-progressFill transition-[width] duration-150"
        style={{ width: `${clamped * 100}%` }}
      />
      {label ? (
        <div className="absolute inset-0 flex items-center justify-start px-2 text-[11px] text-text">
          {label}
        </div>
      ) : null}
    </div>
  );
}
