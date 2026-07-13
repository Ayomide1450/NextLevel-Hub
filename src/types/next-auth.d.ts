import { DefaultSession } from "next-auth";

// Extends the default session type so `session.user.id` is typed correctly
// wherever useSession() or auth() is called across the app.
declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role?: string;
      accountType?: "user" | "admin";
    } & DefaultSession["user"];
  }
}
