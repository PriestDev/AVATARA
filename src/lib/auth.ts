import NextAuth from "next-auth";
import Credentials from "next-auth/providers/credentials";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { db } from "@/lib/db";
import { rateLimit } from "@/lib/rate-limit";
const creds = z.object({ email: z.string().email(), password: z.string().min(8).max(128) });
export const { handlers, auth, signIn, signOut } = NextAuth({
  session: { strategy: "jwt" },
  pages: { signIn: "/login" },
  providers: [Credentials({
    async authorize(raw) {
      const p = creds.safeParse(raw); if (!p.success) return null;
      const email = p.data.email.toLowerCase();
      if (!rateLimit(`login:${email}`, 10, 15 * 60_000)) return null;
      const u = await db.user.findUnique({ where: { email } });
      if (!u?.emailVerified || !u.passwordHash || !(await bcrypt.compare(p.data.password, u.passwordHash))) return null;
      return { id: u.id, name: u.name, email: u.email };
    },
  })],
  callbacks: {
    jwt({ token, user }) { if (user?.id) token.sub = user.id; return token; },
    session({ session, token }) { if (token.sub) (session.user as { id?: string }).id = token.sub; return session; },
  },
});
