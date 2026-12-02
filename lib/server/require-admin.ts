
import { getSessionUser, type SessionUser } from "./session";

type AdminAccess =
  | {
      ok: true;
      user: SessionUser;
    }
  | {
      ok: false;
      status: 401 | 403;
      message: string;
    };

export async function requireAdmin(): Promise<AdminAccess> {
  const user = await getSessionUser();

  if (!user) {
    return {
      ok: false,
      status: 401,
      message: "Silakan login terlebih dahulu.",
    };
  }

  if (user.role !== "admin") {
    return {
      ok: false,
      status: 403,
      message: "Akses hanya untuk administrator.",
    };
  }

  return {
    ok: true,
    user,
  };
}
