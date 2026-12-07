import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-0.5 text-xs font-medium",
  {
    variants: {
      variant: {
        neutral: "border-border bg-secondary text-foreground",
        accent: "border-[#0F766E]/30 bg-[#0F766E]/10 text-[#0F766E]",
        success: "border-[#15803D]/30 bg-[#15803D]/10 text-[#15803D]",
        warning: "border-[#B45309]/30 bg-[#B45309]/10 text-[#92400E]",
        error: "border-[#B91C1C]/30 bg-[#B91C1C]/10 text-[#991B1B]",
      },
    },
    defaultVariants: {
      variant: "neutral",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
