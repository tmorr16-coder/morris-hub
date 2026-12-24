export const dynamic = "force-dynamic";

import { createAdminClient } from "@/lib/supabase/admin";
import { getCurrentUser } from "@/lib/supabase/server";
import { getCurrentUserId } from "@/lib/health/auth";
import { getUserTimezone } from "@/lib/timezone";
import MedicationsClient, { type Med, type TakenDose } from "./_components/MedicationsClient";
import { LargeTitle } from "@/components/ios";

export default async function MedicationsPage() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = createAdminClient() as any;
  const [userId, user] = await Promise.all([getCurrentUserId(), getCurrentUser()]);
  const tz = getUserTimezone(user?.user_metadata), today = new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date());

  const [meds, doses] = await Promise.all([
    db.from("medications").select("id, name, dose, schedule").eq("user_id", userId).eq("active", true).order("created_at", { ascending: true }),
    db.from("medication_doses").select("medication_id, slot, taken_at").eq("user_id", userId).eq("day", today),
  ]);
  const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: tz });

  return (
    <div className="ios-scroll">
      <LargeTitle title="Medicines" />
      <MedicationsClient key={today} today={today} failed={!!meds.error} initialMeds={(meds.data ?? []) as Med[]}
        initialTaken={((doses.data ?? []) as { medication_id: string; slot: number; taken_at: string }[]).map((d): TakenDose => ({ med: d.medication_id, slot: d.slot, at: clock(d.taken_at) }))} />
    </div>
  );
}
