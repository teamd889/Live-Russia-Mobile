import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';

export interface StreakStats {
  current_streak: number;
  longest_streak: number;
  total_days: number;
  freezes: number;
  last_active_date: string | null;
  grace_used_date: string | null;
  messages_today: number;
  reactions_today: number;
}

export const STREAK_TIERS = [
  { days: 30, name: 'Cold Ember', color: '#f97316', icon: 'flame' },
  { days: 60, name: 'Inferno', color: '#ef4444', icon: 'flame' },
  { days: 100, name: 'Amethyst Storm', color: '#a855f7', icon: 'crown' },
  { days: 180, name: 'Eternal Flame', color: '#fbbf24', icon: 'crown' },
  { days: 365, name: 'Immortal', color: '#22d3ee', colorName: 'text-cyan-300', icon: 'shield' },
] as const;

export function tierForStreak(days: number) {
  return [...STREAK_TIERS].reverse().find((t) => days >= t.days) || null;
}

export function nextTierForStreak(days: number) {
  return STREAK_TIERS.find((t) => days < t.days) || null;
}

export const BADGES: Record<string, { label: string; icon: string; color: string; description: string }> = {
  kindling: { label: 'Kindling', icon: '🌱', color: '#84cc16', description: 'Light your flame on day 1' },
  spark: { label: 'Spark', icon: '⚡', color: '#facc15', description: 'Stay active for 3 days' },
  'steady-flame': { label: 'Steady Flame', icon: '🔥', color: '#f97316', description: '7 days of continuous visits' },
};

const HEARTBEAT_MS = 60_000;

/** Counts a chat message or reaction toward today's streak fuel (fire-and-forget). */
export async function recordEngagement(kind: 'message' | 'reaction'): Promise<void> {
  try {
    await supabase.rpc('record_engagement', { p_kind: kind });
  } catch {
    /* fuel tracking is best-effort */
  }
}

/** Signs the member in for the day (idempotent), then keeps presence fresh. */
export function useStreakHeartbeat(): StreakStats | null {
  const [stats, setStats] = useState<StreakStats | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function beat() {
      const { data: auth } = await supabase.auth.getSession();
      if (!auth.session) return;

      try {
        await supabase.rpc('touch_streak');
        await supabase.rpc('heartbeat');
      } catch {
        /* presence is best-effort */
      }

      const { data } = await supabase
        .from('member_streaks')
        .select(
          'current_streak, longest_streak, total_days, freezes, last_active_date, grace_used_date, messages_today, reactions_today',
        )
        .eq('user_id', (await supabase.auth.getUser()).data.user?.id || '');
      if (!cancelled) setStats((data as StreakStats[] | null)?.[0] ?? null);
    }

    beat();
    const timer = setInterval(beat, HEARTBEAT_MS);
    const onUnload = () => {
      void supabase.rpc('heartbeat');
    };
    window.addEventListener('beforeunload', onUnload);
    return () => {
      cancelled = true;
      clearInterval(timer);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, []);

  return stats;
}
