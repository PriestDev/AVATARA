"use client";
import { PhoneOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
export function EndCallDialog({ onConfirm }: { onConfirm: () => void }) {
  return (<Dialog><DialogTrigger asChild><Button variant="destructive" className="h-11 rounded-full px-5" aria-label="End call"><PhoneOff size={18} />End</Button></DialogTrigger>
    <DialogContent><DialogTitle>End this call?</DialogTitle><DialogDescription>You&apos;ll return to the dashboard.</DialogDescription>
      <div className="mt-5 flex justify-end gap-2"><DialogClose asChild><Button variant="outline">Stay</Button></DialogClose><Button variant="destructive" onClick={onConfirm}>End call</Button></div></DialogContent></Dialog>);
}
