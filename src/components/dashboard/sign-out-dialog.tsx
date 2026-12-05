"use client";
import { LogOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { signOut } from "next-auth/react";
export function SignOutDialog() {
  return (<Dialog><DialogTrigger asChild><button aria-label="Sign out" className="text-neutral-400 hover:text-white"><LogOut size={16} /></button></DialogTrigger>
    <DialogContent><DialogTitle>Sign out?</DialogTitle><DialogDescription>Saved characters stay on this device.</DialogDescription>
      <div className="mt-5 flex justify-end gap-2"><DialogClose asChild><Button variant="outline">Cancel</Button></DialogClose>
        <Button onClick={() => { void signOut({ callbackUrl: "/login" }); }}>Sign out</Button></div></DialogContent></Dialog>);
}
