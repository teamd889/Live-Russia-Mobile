import { useEffect, useState } from 'react';
import { Flame, Shield, Calendar, ChevronLeft, ChevronRight, Award, Snowflake, Clock, Zap } from 'lucide-react';
import { PageHeader } from '@/components/AppShell';
import { Panel, PanelHeader, EmptyState } from '@/components/ui';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/store/AppContext';
import { useStreakHeartbeat, STREAK_TIERS, tierForStreak, nextTierForStreak, BADGES } from '@/lib/streaks';
import type { PageId } from '@/types';
import { cn } from '@/lib/utils';

interface StreakEvent {
  id: string;
  kind: string;
  detail: string;
  created_at: string;
}

interface BadgeRow {
  badge_key: string;
  earned_at: string;
}

const FUEL_RULES = [
  { minDays: 0, label: 'Days 1–2', visits: true, messages: 0, reactions: 0 },
  { minDays: 3, label: 'Days 3+', visits: true, messages: 1, reactions: 0 },
  { minDays: 7, label: 'Days 7+', visits: true, messages: 3, reactions: 3 },
  { minDays: 30, label: 'Days 30+', visits: true, messages: 5, reactions: 5 },
  { minDays: 100, label: 'Days 100+', visits: true, messages: 7, reactions: 7 },
];

export function StreakDashboardPage() {
  const { navigate } = useApp();
  const streak = useStreakHeartbeat();
  const [events, setEvents] = useState<StreakEvent[]>([]);
  const [badges, setBadges] = useState<BadgeRow[]>([]);
  const [calMonth, setCalMonth] = useState(() => {
    const d = new Date();
    return { year: d.getFullYear(), month: d.getMonth() };
  });

  const userId = useApp().profileId;

  useEffect(() => {
    async function load() {
      const { data: auth } = await supabase.auth.getSession();
      if (!auth.session) return;
      const uid = (await supabase.auth.getUser()).data.user?.id;
      if (!uid) return;
      const [evRes, badgeRes] = await Promise.all([
        supabase.from('streak_events').select('*').eq('user_id', uid).order('created_at', { ascending: false }).limit(50),
        supabase.from('member_badges').select('*').eq('user_id', uid).order('earned_at', { ascending: false }),
      ]);
      setEvents((evRes.data as StreakEvent[]) || []);
      setBadges((badgeRes.data as BadgeRow[]) || []);
    }
    void load();
  }, [streak?.last_active_date, userId]);

  if (!streak) {
    return (
      <div className="space-y-6">
        <PageHeader title="Streak Dashboard" subtitle="Track your daily flame" icon={<Flame className="h-5 w-5" />} />
        <div className="flex justify-center py-12">
          <Flame className="h-8 w-8 animate-pulse text-orange-500" />
        </div>
      </div>
    );
  }

  const current = streak.current_streak;
  const tier = tierForStreak(current);
  const next = nextTierForStreak(current);
  const progressPct = next ? Math.min(100, Math.round(((current - (tier?.days || 0)) / (next.days - (tier?.days || 0))) * 100)) : 100;
  const fuel = [...FUEL_RULES].reverse().find((r) => current >= r.minDays) || FUEL_RULES[0];
  const fuelDone = !fuel.messages || streak.messages_today >= fuel.messages;
  const reactionsDone = !fuel.reactions || streak.reactions_today >= fuel.reactions;

  // Calendar
  const first = new Date(calMonth.year, calMonth.month, 1);
  const daysInMonth = new Date(calMonth.year, calMonth.month + 1, 0).getDate();
  const leadBlanks = first.getDay();
  const todayIso = new Date().toISOString().slice(0, 10);
  const lastActive = streak.last_active_date;
  const monthLabel = first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  const moveMonth = (delta: number) => {
    setCalMonth((m) => {
      const d = new Date(m.year, m.month + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
  };

  const kindIcons: Record<string, React.ReactNode> = {
    visit: <Flame className="h-4 w-4 text-orange-400" />,
    grace: <Clock className="h-4 w-4 text-amber-300" />,
    freeze: <Snowflake className="h-4 w-4 text-cyan-300" />,
    badge: <Award className="h-4 w-4 text-gold-400" />,
    tier: <Zap className="h-4 w-4 text-gold-300" />,
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Streak Dashboard"
        subtitle="Keep your flame alive — visit daily"
        icon={<Flame className="h-5 w-5" />}
        actions={
          <div className="flex items-center gap-2">
            <span className="chip border border-cyan-500/30 bg-cyan-500/10 text-cyan-300">
              <Snowflake className="h-3 w-3" /> {streak.freezes} free{streak.freezes === 1 ? '' : 'zes'} left
            </span>
          </div>
        }
      />

      {/* Current flame */}
      <Panel className="overflow-hidden">
        <div className="relative p-6 text-center">
          <div
            className="pointer-events-none absolute -top-24 left-1/2 h-64 w-64 -translate-x-1/2 rounded-full blur-3xl"
            style={{ background: `${tier?.color || '#f97316'}22` }}
          />
          <div className="relative inline-flex items-center justify-center">
            <span className={cn('text-7xl', active(streak))} aria-hidden="true">🔥</span>
            <span className="ml-3 font-display text-6xl font-bold text-white">{current}</span>
          </div>
          <p className="mt-2 font-display text-lg font-semibold uppercase tracking-wide" style={{ color: tier?.color || '#f97316' }}>
            {tier ? tier.name : 'Kindling Stage'}
          </p>
          <p className="mt-1 text-sm text-ink-300">
            Longest: {streak.longest_streak} days · Total active days: {streak.total_days}
          </p>
          {next && (
            <div className="mx-auto mt-4 max-w-sm">
              <div className="flex justify-between text-xs text-ink-300">
                <span>{next.name} at {next.days} days</span>
                <span>{next.days - current} to go</span>
              </div>
              <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-ink-800">
                <div className="h-full rounded-full bg-gold-gradient transition-all duration-500" style={{ width: `${progressPct}%` }} />
              </div>
            </div>
          )}
        </div>
      </Panel>

      {/* Fuel for today */}
      <Panel>
        <PanelHeader icon={<Zap className="h-5 w-5" />} title="Fuel for Today" subtitle={`Requires at ${fuel.label}`} />
        <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-3">
          <FuelCard done label="Visit the community" note="Automatic — you're here!" />
          <FuelCard done={fuelDone} label={`Send ${fuel.messages} message${(fuel.messages || 0) === 1 ? '' : 's'} in chat`} note={`Today: ${streak.messages_today}/${fuel.messages || 0}`} onClick={() => navigate('chat')} />
          <FuelCard done={reactionsDone} label={`React ${fuel.reactions} time${(fuel.reactions || 0) === 1 ? '' : 's'}`} note={`Today: ${streak.reactions_today}/${fuel.reactions || 0}`} onClick={() => navigate('chat')} />
        </div>
        {!fuelDone && (
          <p className="border-t border-white/5 px-5 py-3 text-xs text-amber-300">
            Your flame needs fuel today — send a message to keep the streak alive. A one-day grace window protects you if you miss.
          </p>
        )}
      </Panel>

      {/* Calendar + journal */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Panel>
          <PanelHeader icon={<Calendar className="h-5 w-5" />} title="Activity Calendar" subtitle={monthLabel} />
          <div className="p-5">
            <div className="mb-3 flex items-center justify-between">
              <button onClick={() => moveMonth(-1)} className="rounded-lg border border-white/5 bg-ink-900/60 p-1.5 text-ink-300 hover:text-gold-400"><ChevronLeft className="h-4 w-4" /></button>
              <p className="font-display text-sm font-semibold uppercase tracking-wide text-white">{monthLabel}</p>
              <button onClick={() => moveMonth(1)} className="rounded-lg border border-white/5 bg-ink-900/60 p-1.5 text-ink-300 hover:text-gold-400"><ChevronRight className="h-4 w-4" /></button>
            </div>
            <div className="grid grid-cols-7 gap-1.5 text-center text-[10px] uppercase tracking-wider text-ink-400">
              {['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'].map((d) => <span key={d} className="py-1">{d}</span>)}
            </div>
            <div className="grid grid-cols-7 gap-1.5">
              {Array.from({ length: leadBlanks }).map((_, i) => <span key={`b${i}`} />)}
              {Array.from({ length: daysInMonth }).map((_, i) => {
                const day = i + 1;
                const iso = `${calMonth.year}-${String(calMonth.month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
                const isActive = lastActive === iso;
                const isToday = todayIso === iso;
                const missed = iso < todayIso && !isActive && iso > (lastActive || '9999');
                return (
                  <span
                    key={day}
                    title={iso}
                    className={cn(
                      'flex h-8 items-center justify-center rounded-lg text-xs',
                      isActive && 'bg-orange-500/25 font-bold text-orange-200 ring-1 ring-orange-400/50',
                      isToday && !isActive && 'ring-1 ring-gold-500/60',
                      missed && 'text-ink-600',
                      !isActive && !isToday && !missed && 'text-ink-300',
                    )}
                    style={!isActive && !missed ? { background: 'rgba(255,255,255,0.03)' } : undefined}
                  >
                    {day}
                  </span>
                );
              })}
            </div>
          </div>
        </Panel>

        <Panel>
          <PanelHeader icon={<Clock className="h-5 w-5" />} title="Flame Journal" subtitle="Your streak history" />
          <div className="max-h-80 space-y-2 overflow-y-auto p-5">
            {events.length === 0 ? (
              <EmptyState icon={<Flame className="h-6 w-6" />} title="No journal yet" subtitle="Your flame story appears here." />
            ) : (
              events.map((e) => (
                <div key={e.id} className="flex items-start gap-3 rounded-xl border border-white/5 bg-ink-900/40 p-3">
                  <span className="mt-0.5">{kindIcons[e.kind] || <Flame className="h-4 w-4 text-orange-400" />}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-white">{e.detail}</p>
                    <p className="text-xs text-ink-400">{new Date(e.created_at).toLocaleString()}</p>
                  </div>
                </div>
              ))
            )}
          </div>
        </Panel>
      </div>

      {/* Badges + tiers */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Panel>
          <PanelHeader icon={<Award className="h-5 w-5" />} title="Badges" subtitle={`${badges.length} earned`} />
          <div className="grid grid-cols-2 gap-3 p-5 sm:grid-cols-3">
            {Object.entries(BADGES).map(([key, b]) => {
              const earned = badges.find((x) => x.badge_key === key);
              return (
                <div key={key} className={cn('rounded-xl border p-4 text-center', earned ? 'border-gold-500/30 bg-gold-500/5' : 'border-white/5 bg-ink-900/40 opacity-40')}>
                  <span className="text-2xl" aria-hidden="true">{b.icon}</span>
                  <p className="mt-1.5 text-xs font-semibold text-white">{b.label}</p>
                  <p className="text-[10px] text-ink-400">{earned ? new Date(earned.earned_at).toLocaleDateString() : 'Locked'}</p>
                </div>
              );
            })}
          </div>
        </Panel>

        <Panel>
          <PanelHeader icon={<Shield className="h-5 w-5" />} title="Streak Tiers" subtitle="Rewards at each milestone" />
          <div className="space-y-2 p-5">
            {STREAK_TIERS.map((t) => {
              const unlocked = current >= t.days;
              return (
                <div key={t.name} className={cn('flex items-center gap-3 rounded-xl border p-3', unlocked ? 'border-gold-500/25 bg-gold-500/5' : 'border-white/5 bg-ink-900/40')}>
                  <span className="h-4 w-4 rounded-full" style={{ background: unlocked ? t.color : '#3f3f46', boxShadow: unlocked ? `0 0 10px ${t.color}88` : undefined }} />
                  <div className="flex-1">
                    <p className="text-sm font-semibold text-white">{t.name}</p>
                    <p className="text-xs text-ink-400">
                      {t.days} days · {t.days >= 100 ? 'ring + colored username' : 'avatar ring'}
                      {t.days >= 180 ? ' + tier icon' : ''}
                    </p>
                  </div>
                  {unlocked && <span className="chip border border-gold-500/30 bg-gold-500/10 text-gold-300">Unlocked</span>}
                </div>
              );
            })}
          </div>
        </Panel>
      </div>
    </div>
  );
}

function active(streak: { last_active_date: string | null }) {
  return streak.last_active_date ? 'animate-flame-flicker' : 'opacity-40';
}

function FuelCard({ done, label, note, onClick }: { done: boolean; label: string; note: string; onClick?: () => void }) {
  return (
    <button
      onClick={onClick}
      disabled={!onClick}
      className={cn(
        'flex flex-col items-start gap-1.5 rounded-xl border p-4 text-left transition-colors',
        done ? 'border-emerald-500/25 bg-emerald-500/5' : 'border-amber-500/25 bg-amber-500/5',
        onClick && 'hover:border-gold-500/40',
      )}
    >
      <span className={cn('text-lg', done ? 'text-emerald-400' : 'text-amber-400')}>{done ? '✓' : '○'}</span>
      <p className="text-sm font-semibold text-white">{label}</p>
      <p className="text-xs text-ink-400">{note}</p>
    </button>
  );
}
