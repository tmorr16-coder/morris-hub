export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/supabase/server";
import { getPreferences } from "@/lib/prefs";
import { LargeTitle, TabBar } from "@/components/ios";
import WeatherWidget from "../_components/WeatherWidget";

export default async function WeatherPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/");

  const prefs = await getPreferences(user.id);
  const hasLocation = prefs.latitude != null && prefs.longitude != null;

  return (
    <div data-ui="ios" className="no-bar">
    <div className="ios-scroll">
      <LargeTitle title="Weather" subtitle={prefs.location_name ?? "Your location"} />
      <div style={{ padding: "0 16px" }}>
        {hasLocation ? (
          <WeatherWidget lat={prefs.latitude as number} lon={prefs.longitude as number} locationName={prefs.location_name ?? ""} />
        ) : (
          <div className="ios-list" style={{ margin: 0, padding: 18 }}>
            <div className="ios-subhead" style={{ color: "var(--ios-label-2)", lineHeight: 1.5 }}>
              Set your location in <a href="/settings" style={{ color: "var(--ios-tint)" }}>Settings</a> to see the local forecast.
            </div>
          </div>
        )}
      </div>
      <div style={{ height: 24 }} />
    </div>
    <TabBar current="more" currentUserId={user.id} sourceApp="hub" />
    </div>
  );
}
