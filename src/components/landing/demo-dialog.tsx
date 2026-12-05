"use client";
import Link from "next/link";
import { Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
export function DemoDialog() {
  return (<Dialog><DialogTrigger asChild><Button variant="outline" className="h-10"><Play size={14} />Watch demo</Button></DialogTrigger>
    <DialogContent className="max-w-xl"><DialogTitle>Product demo</DialogTitle>
      <DialogDescription>Placeholder — a recorded walkthrough will appear here.</DialogDescription>
      <div className="mt-4 grid aspect-video place-items-center rounded-lg border border-neutral-800 bg-neutral-900"><Play className="text-neutral-500" /></div>
      <Button asChild className="mt-4 w-full"><Link href="/signup">Get started</Link></Button></DialogContent></Dialog>);
}
