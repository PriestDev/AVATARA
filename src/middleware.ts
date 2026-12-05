import { auth } from "@/lib/auth";
import { NextResponse } from "next/server";

export default auth((req) => {
  if (!req.auth?.user?.id) return NextResponse.redirect(new URL("/login", req.url));
  return NextResponse.next();
});

export const config = { matcher: ["/dashboard/:path*", "/settings/:path*", "/call/:path*", "/studio/:path*", "/top-up/:path*"] };
