"use client";
import * as D from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
export const Dialog = D.Root; export const DialogTrigger = D.Trigger; export const DialogClose = D.Close;
export function DialogContent({ className, children, ...p }: React.ComponentProps<typeof D.Content>) {
  return (<D.Portal><D.Overlay className="fixed inset-0 z-50 bg-black/70" />
    <D.Content className={cn("fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 -translate-y-1/2 rounded-xl border border-neutral-800 bg-neutral-950 p-6", className)} {...p}>
      {children}<D.Close aria-label="Close" className="absolute right-4 top-4 text-neutral-400 hover:text-white"><X size={16} /></D.Close></D.Content></D.Portal>);
}
export const DialogTitle = ({ className, ...p }: React.ComponentProps<typeof D.Title>) => <D.Title className={cn("text-lg font-semibold", className)} {...p} />;
export const DialogDescription = ({ className, ...p }: React.ComponentProps<typeof D.Description>) => <D.Description className={cn("mt-1 text-sm text-neutral-400", className)} {...p} />;
