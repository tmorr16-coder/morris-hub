import BuilderClient from './_components/BuilderClient';
import { getLastWorkout } from '../_lib/last-workout';
import { getRecentMuscles } from '../_lib/recent-muscles';
import { getCurrentUserId } from '@/lib/health/auth';
import { getCurrentUser } from '@/lib/supabase/server';
import { getUserTimezone } from '@/lib/timezone';
import { LargeTitle } from '@/components/ios';

export default async function BuilderPage({ searchParams }: { searchParams: Promise<{ mode?: string }> }) {
  const [userId, user, { mode }] = await Promise.all([getCurrentUserId(), getCurrentUser(), searchParams]);
  const today = new Date().toLocaleDateString('sv', { timeZone: getUserTimezone(user?.user_metadata) });
  const [lastWorkout, recent] = await Promise.all([getLastWorkout(userId), getRecentMuscles(userId, today)]);

  return (
    <div className="ios-scroll">
      <LargeTitle title="What are we working?" />
      <BuilderClient lastWorkout={lastWorkout} recent={recent} initialMode={mode === 'cardio' ? 'cardio' : 'strength'} />
    </div>
  );
}
