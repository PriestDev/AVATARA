import "./globals.css";
import type { Metadata } from "next";
export const metadata: Metadata = { title: "Avatara — AI character calls", description: "Frontend demo" };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (<html lang="en" className="dark"><body>{children}</body></html>);
}
