import { getSessionUser, type SessionUser } from "./server/session";

export type AuthStatus = "guest" | "unverified" | "verified";

export async function getAuthUser(): Promise<SessionUser | null> {
  try {
    return await getSessionUser();
  } catch (error) {
    console.error("[getAuthUser]", error);
    return null;
  }
}

export async function getAuthStatus(): Promise<AuthStatus> {
  const user = await getAuthUser();

  if (!user) return "guest";

  return user.verified ? "verified" : "unverified";
}