import { redirect } from "next/navigation";
import AdminShell from "@/components/admin/AdminShell";
import { verifyAdmin } from "@/lib/utils/admin-auth";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  try {
    await verifyAdmin();
  } catch (error) {
    redirect(error instanceof Error && error.message === "Admin privileges required" ? "/" : "/login");
  }
  return <AdminShell>{children}</AdminShell>;
}
