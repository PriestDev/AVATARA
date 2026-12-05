import * as React from "react";
import { cn } from "@/lib/utils";
export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(({ className, ...p }, ref) => (
  <input ref={ref} className={cn("h-9 w-full rounded-lg border border-neutral-800 bg-neutral-900 px-3 text-sm outline-none focus:border-accent", className)} {...p} />));
Input.displayName = "Input";
