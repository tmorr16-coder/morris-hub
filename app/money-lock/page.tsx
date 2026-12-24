export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/supabase/server";
import { justSignedIn, pinStatus } from "@/lib/finance/pin";
import { safeNext } from "@/lib/finance/pin-core";
import { IOSScreen, LargeTitle, TabBar } from "@/components/ios";
import LockForm from "./_components/LockForm";

export default async function MoneyLockPage({ searchParams }: { searchParams: Promise<{ next?: string; reset?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const { next, reset } = await searchParams;
  const status = await pinStatus(user.id);
  if (!status.locked) redirect(safeNext(next));
  const canReset = reset === "1" && !status.unavailable && await justSignedIn();

  return (
    <IOSScreen>
      <LargeTitle title={canReset ? "New Money PIN" : "Money is locked"} />
      <div className="page-pad stack">
        {status.unavailable
          ? <p className="err" role="alert">Your PIN couldn’t be checked right now, so Money stays locked. Try again in a moment.</p>
          : <LockForm next={safeNext(next)} waitUntil={status.waitUntil} mode={canReset ? "reset" : "unlock"} triedReset={reset === "1" && !canReset} />}
      </div>
      <TabBar current="more" currentUserId={user.id} sourceApp="finance" />
    </IOSScreen>
  );
}
