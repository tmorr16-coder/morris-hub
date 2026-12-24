import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/supabase/server";
import { hasModuleAccess } from "@/lib/module-access";
import { TabBar } from "@/components/ios";
import { pinStatus } from "@/lib/finance/pin";
import KeepOpen from "./_components/KeepOpen";

export const metadata: Metadata = { title: "Money · morrisai.family" };

export default async function FinanceLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const [hasFinance, pin] = await Promise.all([hasModuleAccess(user.id, "finance"), pinStatus(user.id)]);

  if (!hasFinance) redirect("/home");

  return (
    <div data-ui="ios">
      {/* The lock itself is in requireFinanceAccess(), which each page and action
          calls. A layout isn't re-run on every navigation, so it can't be the gate. */}
      {children}
      {pin.left !== null && <KeepOpen left={pin.left} />}
      <TabBar current="more" currentUserId={user.id} sourceApp="finance" />
    </div>
  );
}
