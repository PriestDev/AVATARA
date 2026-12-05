import { NextResponse, type NextRequest } from "next/server";
// Cheap redirect for signed-out visitors (cookie presence only). Real authorization happens in every API route.
export function middleware(req: NextRequest) {
  const has = req.cookies.get("authjs.session-token") || req.cookies.get("__Secure-authjs.session-token");
  return has ? NextResponse.next() : NextResponse.redirect(new URL("/login", req.url));
}
export const config = { matcher: ["/dashboard/:path*", "/settings/:path*", "/call/:path*", "/studio/:path*"] };
