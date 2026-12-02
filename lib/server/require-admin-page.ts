import { redirect } from "next/navigation";
import { requireAdmin } from "./require-admin";
import type { SessionUser } from "./session";

export async function requireAdminPage(): Promise<SessionUser> {
  const access = await requireAdmin();

  if (access.ok) {
    return access.user;
  }

  if (access.status === 401) {
    redirect("/admin/masuk");
  }

  redirect("/");
}
