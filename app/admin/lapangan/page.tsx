import type { Metadata } from "next";
import CourtsScreen from "@/components/admin/courts/CourtsScreen";
import { requireAdminPage } from "@/lib/server/require-admin-page";
import { loadAdminCourtsData } from "@/lib/server/admin-courts";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Lapangan — Panel admin Gelanggang",
  robots: { index: false, follow: false },
};

export default async function AdminCourtsPage() {
  await requireAdminPage();

  const data = await loadAdminCourtsData();

  return <CourtsScreen data={data} failOnce={false} />;
}
