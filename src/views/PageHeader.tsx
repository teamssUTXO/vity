import type { ReactNode } from "react";

export function PageHeader({
  title,
  eyebrow,
  badge,
  children,
}: {
  title: string;
  eyebrow?: string;
  badge?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      {eyebrow && <span className="text-sm text-muted first-letter:uppercase">{eyebrow}</span>}
      <div className="flex items-center gap-3">
        <h1 className="font-head text-[28px] font-semibold tracking-[-0.02em]">{title}</h1>
        {badge && (
          <span className="rounded-full bg-soft px-2.5 py-px text-xs font-medium text-muted">{badge}</span>
        )}
      </div>
      {children && <p className="text-muted">{children}</p>}
    </div>
  );
}
