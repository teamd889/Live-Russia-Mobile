import { useState, useEffect, useCallback } from 'react';
import {
  User,
  Calendar,
  Gamepad2,
  CheckCircle2,
  Radio,
  Pencil,
  Share2,
  Star,
  Loader2,
  ArrowLeft,
  Camera,
  Image as ImageIcon,
  Upload,
  UserPlus,
  UserCheck,
  MessagesSquare,
  Flame,
  Award,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useApp } from '@/store/AppContext';
import { PageHeader } from '@/components/AppShell';
import { Panel, PanelHeader, Badge, EmptyState } from '@/components/ui';
import { Avatar, StatusBadge } from '@/components/Status';
import { RoleBadges, RoleName, ProfileFrame } from '@/components/RoleBadge';
import { roleMeta, type RbacRole } from '@/lib/rbac';
import { tierForStreak, BADGES } from '@/lib/streaks';
import { cn } from '@/lib/utils';

interface ProfileData {
  id: string;
  handle: string;
  display_name: string;
  avatar_initials: string;
  accent: string;
  bio: string;
  game: string;
  verified: boolean;
  discord_connected: boolean;
  discord_username: string | null;
  discord_status: string;
  reputation: number;
  created_at: string;
  avatar_url: string | null;
  cover_url: string | null;
}

interface ActivityRow {
  id: string;
  label: string;
  detail: string;
  created_at: string;
}

export function ProfilePage() {
  const { profile, user, refreshProfile, profileId, setProfileId, navigate } = useApp();
  const [tab, setTab] = useState<'overview' | 'activity' | 'files'>('overview');
  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState({ display_name: '', bio: '', game: '', accent: '#d4a017' });
  const [saving, setSaving] = useState(false);
  const [activity, setActivity] = useState<ActivityRow[]>([]);
  const [loadingActivity, setLoadingActivity] = useState(true);
  const [viewedProfile, setViewedProfile] = useState<ProfileData | null>(null);
  const [loadingViewed, setLoadingViewed] = useState(false);
  const [viewedRole, setViewedRole] = useState<RbacRole>('Member');
  const [viewedSecondaryRole, setViewedSecondaryRole] = useState<RbacRole | null>(null);

  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isFollowing, setIsFollowing] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const [followCounts, setFollowCounts] = useState({ followers: 0, following: 0 });
  const [viewedStreak, setViewedStreak] = useState<{ current_streak: number; longest_streak: number; total_days: number } | null>(null);
  const [viewedBadges, setViewedBadges] = useState<{ badge_key: string; earned_at: string }[]>([]);

  const isOwnProfile = !profileId || profileId === user?.id;

  const fetchActivity = useCallback(async (uid: string) => {
    setLoadingActivity(true);
    const { data } = await supabase
      .from('activity_logs')
      .select('id, label, detail, created_at')
      .eq('user_id', uid)
      .order('created_at', { ascending: false })
      .limit(20);
    setActivity((data as ActivityRow[]) || []);
    setLoadingActivity(false);
  }, []);

  const fetchViewedProfile = useCallback(async (uid: string) => {
    setLoadingViewed(true);
    const { data } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', uid)
      .maybeSingle();
    setViewedProfile(data as ProfileData | null);

    const { data: authData } = await supabase
      .from('profiles')
      .select('id')
      .eq('id', uid)
      .maybeSingle();

    if (authData) {
      const { data: roleData } = await supabase.rpc('get_user_role', { target_user: uid });
      if (roleData && typeof roleData === 'string') {
        setViewedRole(roleData as RbacRole);
      }
    }

    if (authData) {
      const { data: roleData } = await supabase.rpc('get_user_role', { target_user: uid });
      if (roleData && typeof roleData === 'string') {
        setViewedRole(roleData as RbacRole);
      }
      const { data: secRoleData } = await supabase.rpc('get_user_secondary_role', { target_user: uid });
      if (secRoleData && typeof secRoleData === 'string') {
        setViewedSecondaryRole(secRoleData as RbacRole);
      } else {
        setViewedSecondaryRole(null);
      }
    }

    setLoadingViewed(false);
  }, []);

  useEffect(() => {
    if (isOwnProfile) {
      setViewedProfile(null);
      if (user?.id) fetchActivity(user.id);
    } else {
      fetchViewedProfile(profileId);
      fetchActivity(profileId);
    }
  }, [isOwnProfile, profileId, user?.id, fetchActivity, fetchViewedProfile]);

  // Follow state + counts + streak/badges for the viewed member
  useEffect(() => {
    if (isOwnProfile || !user || !profileId) {
      setIsFollowing(false);
      setFollowCounts({ followers: 0, following: 0 });
      setViewedStreak(null);
      setViewedBadges([]);
      return;
    }
    let cancelled = false;
    void (async () => {
      const [followRes, followersRes, followingRes, streakRes, badgeRes] = await Promise.all([
        supabase.from('member_follows').select('id').eq('follower_id', user.id).eq('following_id', profileId).maybeSingle(),
        supabase.from('member_follows').select('id', { count: 'exact', head: true }).eq('following_id', profileId),
        supabase.from('member_follows').select('id', { count: 'exact', head: true }).eq('follower_id', profileId),
        supabase.from('member_streaks').select('current_streak, longest_streak, total_days').eq('user_id', profileId).maybeSingle(),
        supabase.from('member_badges').select('badge_key, earned_at').eq('user_id', profileId).order('earned_at', { ascending: false }),
      ]);
      if (cancelled) return;
      setIsFollowing(!!followRes.data);
      setFollowCounts({ followers: followersRes.count || 0, following: followingRes.count || 0 });
      setViewedStreak((streakRes.data as { current_streak: number; longest_streak: number; total_days: number } | null) || null);
      setViewedBadges((badgeRes.data as { badge_key: string; earned_at: string }[]) || []);
    })();
    return () => {
      cancelled = true;
    };
  }, [isOwnProfile, profileId, user]);

  const handleFollow = async () => {
    if (!user || !profileId || followBusy) return;
    setFollowBusy(true);
    if (isFollowing) {
      const { error } = await supabase.from('member_follows').delete().eq('follower_id', user.id).eq('following_id', profileId);
      if (!error) {
        setIsFollowing(false);
        setFollowCounts((c) => ({ ...c, followers: Math.max(0, c.followers - 1) }));
      }
    } else {
      const { error } = await supabase.rpc('follow_member', { p_target: profileId });
      if (!error) {
        setIsFollowing(true);
        setFollowCounts((c) => ({ ...c, followers: c.followers + 1 }));
      }
    }
    setFollowBusy(false);
  };

  const handleStartConversation = async () => {
    if (!profileId) return;
    const topic = window.prompt('Conversation topic (optional):') || 'Conversation';
    const body = window.prompt('Your first message:');
    if (!body || !body.trim()) return;
    const { data, error } = await supabase.rpc('start_conversation', {
      p_recipient: profileId,
      p_topic: topic,
      p_body: body.trim(),
    });
    if (error) {
      window.alert(error.message);
      return;
    }
    setProfileId('');
    navigate('messages');
    void data;
  };

  const activeProfile = isOwnProfile ? profile : viewedProfile;

  const startEdit = () => {
    setEditForm({
      display_name: profile?.display_name || '',
      bio: profile?.bio || '',
      game: profile?.game || '',
      accent: profile?.accent || '#d4a017',
    });
    setEditing(true);
  };

  const saveEdit = async () => {
    if (!user) return;
    setSaving(true);
    const { error } = await supabase
      .from('profiles')
      .update({
        display_name: editForm.display_name,
        bio: editForm.bio,
        game: editForm.game,
        accent: editForm.accent,
      })
      .eq('id', user.id);
    setSaving(false);
    if (!error) {
      await refreshProfile();
      setEditing(false);
    }
  };

  const handleImageUpload = async (file: File, type: 'avatar' | 'cover') => {
    if (!user) return;
    setUploadError(null);

    if (!file.type.startsWith('image/')) {
      setUploadError('Please select an image file.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setUploadError('Image must be under 5MB.');
      return;
    }

    const setUploading = type === 'avatar' ? setUploadingAvatar : setUploadingCover;
    setUploading(true);

    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg';
      const filePath = `${user.id}/${type}-${Date.now()}.${ext}`;

      const { error: upErr } = await supabase.storage
        .from('attachments')
        .upload(filePath, file, { cacheControl: '3600', upsert: true });

      if (upErr) {
        setUploadError(`Upload failed: ${upErr.message}`);
        setUploading(false);
        return;
      }

      const { data: urlData } = supabase.storage.from('attachments').getPublicUrl(filePath);
      const url = urlData.publicUrl;

      const col = type === 'avatar' ? 'avatar_url' : 'cover_url';
      const { error: updErr } = await supabase.from('profiles').update({ [col]: url }).eq('id', user.id);

      if (updErr) {
        setUploadError(`Save failed: ${updErr.message}`);
      } else {
        await refreshProfile();
      }
    } catch {
      setUploadError('An unexpected error occurred during upload.');
    }
    setUploading(false);
  };

  const goBack = () => {
    setProfileId(user?.id || '');
    navigate('forum');
  };

  if (!isOwnProfile && loadingViewed) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-gold-500" />
      </div>
    );
  }

  if (!activeProfile) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-6 w-6 animate-spin text-gold-500" />
      </div>
    );
  }

  const discordStatus = (activeProfile.discord_status as 'online' | 'idle' | 'dnd' | 'offline') || 'offline';
  const displayRole = isOwnProfile ? (profile ? (user?.app_metadata?.role as RbacRole) || 'Member' : 'Member') : viewedRole;
  const secondaryRole = isOwnProfile ? (user?.app_metadata?.secondary_role as RbacRole) || null : viewedSecondaryRole;

  return (
    <div className="space-y-6">
      <PageHeader
        title={isOwnProfile ? 'My Profile' : 'Member Profile'}
        subtitle={isOwnProfile ? 'Your community identity and record' : `Viewing ${activeProfile.handle}`}
        icon={<User className="h-5 w-5" />}
        actions={!isOwnProfile ? (
          <button onClick={goBack} className="btn-ghost px-3 py-2 text-xs">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Community Platform
          </button>
        ) : undefined}
      />

      <Panel className="relative overflow-hidden">
        {/* Cover photo */}
        <div className="relative h-36 sm:h-48 overflow-hidden bg-gradient-to-r from-ink-800 via-ink-850 to-ink-900">
          <div className="pointer-events-none absolute inset-0 bg-grid-dark bg-grid-32 opacity-30" />
          <div className="absolute -right-20 -top-20 h-60 w-60 rounded-full blur-3xl" style={{ background: `${activeProfile.accent || '#d4a017'}15` }} />
          {activeProfile.cover_url && (
            <img src={activeProfile.cover_url} alt="Cover" className="absolute inset-0 h-full w-full object-cover" />
          )}
          {isOwnProfile && (
            <label className="absolute bottom-3 right-3 cursor-pointer rounded-lg border border-white/10 bg-black/60 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-white backdrop-blur-sm transition-all hover:border-gold-500/40 hover:text-gold-300">
              {uploadingCover ? <Loader2 className="h-3 w-3 animate-spin" /> : <><Camera className="mr-1 inline h-3 w-3" /> Cover</>}
              <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImageUpload(f, 'cover'); }} />
            </label>
          )}
        </div>
        <div className="px-6 pb-6">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div className="-mt-14 flex items-end gap-4">
              <div className="relative rounded-2xl ring-4 ring-ink-850">
                <ProfileFrame role={displayRole} size={96}>
                  {activeProfile.avatar_url ? (
                    <img src={activeProfile.avatar_url} alt={activeProfile.handle} className="h-full w-full object-cover" />
                  ) : (
                    <Avatar initials={activeProfile.avatar_initials || 'LR'} accent={activeProfile.accent || '#d4a017'} status={discordStatus} size="xl" ring={false} />
                  )}
                </ProfileFrame>
                {isOwnProfile && (
                  <label className="absolute -bottom-1 -right-1 cursor-pointer rounded-full border-2 border-ink-850 bg-gold-500 p-1.5 text-ink-950 transition-transform hover:scale-110">
                    {uploadingAvatar ? <Loader2 className="h-3 w-3 animate-spin" /> : <Camera className="h-3 w-3" />}
                    <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImageUpload(f, 'avatar'); }} />
                  </label>
                )}
              </div>
              <div className="pb-1">
                <div className="flex items-center gap-2">
                  <RoleName role={displayRole} className="text-2xl">{activeProfile.display_name}</RoleName>
                  {activeProfile.verified && <CheckCircle2 className="h-5 w-5 text-emerald-400" />}
                </div>
                <p className="text-sm text-ink-300">@{activeProfile.handle}</p>
                <div className="mt-1 flex items-center gap-3 text-xs text-ink-300">
                  <span><span className="font-semibold text-white">{isOwnProfile ? followCounts.followers : followCounts.followers}</span> Followers</span>
                  <span><span className="font-semibold text-white">{followCounts.following}</span> Following</span>
                </div>
                <div className="mt-2">
                  <RoleBadges primaryRole={displayRole} secondaryRole={secondaryRole} size="sm" />
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {!isOwnProfile && (
                <>
                  <button
                    onClick={handleFollow}
                    disabled={followBusy}
                    className={cn(
                      'flex items-center gap-1.5 px-3 py-2 text-xs font-semibold transition-all disabled:opacity-50',
                      isFollowing ? 'btn-ghost' : 'btn-gold',
                    )}
                  >
                    {followBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : isFollowing ? <UserCheck className="h-3.5 w-3.5" /> : <UserPlus className="h-3.5 w-3.5" />}
                    {isFollowing ? 'Following' : 'Follow'}
                  </button>
                  <button onClick={handleStartConversation} className="btn-outline px-3 py-2 text-xs">
                    <MessagesSquare className="h-3.5 w-3.5" /> Start Conversation
                  </button>
                </>
              )}
              <button className="btn-ghost px-3 py-2 text-xs">
                <Share2 className="h-3.5 w-3.5" /> Share
              </button>
              {isOwnProfile && (
                editing ? (
                  <>
                    <button onClick={() => setEditing(false)} className="btn-ghost px-3 py-2 text-xs">Cancel</button>
                    <button onClick={saveEdit} disabled={saving} className="btn-gold px-3 py-2 text-xs">
                      {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : 'Save'}
                    </button>
                  </>
                ) : (
                  <button onClick={startEdit} className="btn-gold px-3 py-2 text-xs">
                    <Pencil className="h-3.5 w-3.5" /> Edit
                  </button>
                )
              )}
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2">
            <StatusBadge status={discordStatus} />
            {activeProfile.verified ? <Badge variant="green">Verified</Badge> : <Badge variant="amber">Pending Verification</Badge>}
            {activeProfile.discord_connected && (
              <Badge variant="violet">
                <Radio className="h-3 w-3" /> Discord linked
              </Badge>
            )}
          </div>

          {uploadError && (
            <div className="mt-3 rounded-lg border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-300">{uploadError}</div>
          )}

          {isOwnProfile && editing ? (
            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-[10px] uppercase tracking-wider text-ink-400">Display Name</label>
                <input
                  value={editForm.display_name}
                  onChange={(e) => setEditForm({ ...editForm, display_name: e.target.value })}
                  className="input-field"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] uppercase tracking-wider text-ink-400">Bio</label>
                <textarea
                  value={editForm.bio}
                  onChange={(e) => setEditForm({ ...editForm, bio: e.target.value })}
                  rows={3}
                  className="input-field resize-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] uppercase tracking-wider text-ink-400">Main Game</label>
                <input
                  value={editForm.game}
                  onChange={(e) => setEditForm({ ...editForm, game: e.target.value })}
                  className="input-field"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] uppercase tracking-wider text-ink-400">Accent Color</label>
                <div className="flex items-center gap-3">
                  <input
                    type="color"
                    value={editForm.accent}
                    onChange={(e) => setEditForm({ ...editForm, accent: e.target.value })}
                    className="h-10 w-12 cursor-pointer rounded-lg border border-white/10 bg-ink-900"
                  />
                  <span className="text-xs text-ink-300">{editForm.accent}</span>
                </div>
              </div>
            </div>
          ) : (
            <>
              <p className="mt-4 max-w-2xl text-sm text-ink-200">{activeProfile.bio || 'No bio set yet.'}</p>

              <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <InfoChip icon={<Calendar className="h-3.5 w-3.5" />} label="Joined" value={new Date(activeProfile.created_at).toLocaleDateString()} />
                <InfoChip icon={<Gamepad2 className="h-3.5 w-3.5" />} label="Main Game" value={activeProfile.game || 'Not set'} />
                <InfoChip
                  icon={<Radio className="h-3.5 w-3.5" />}
                  label="Discord"
                  value={activeProfile.discord_connected ? activeProfile.discord_username ?? 'Linked' : 'Not connected'}
                />
              </div>

              {/* Streak section — replaces the old Reputation stat */}
              <div className="mt-4 rounded-xl border border-orange-500/20 bg-orange-500/5 p-4">
                <div className="flex items-center justify-between">
                  <p className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-orange-300">
                    🔥 Streak
                  </p>
                  {viewedStreak && tierForStreak(viewedStreak.current_streak) && (
                    <span className="chip border text-xs" style={{ borderColor: `${tierForStreak(viewedStreak.current_streak)!.color}55`, color: tierForStreak(viewedStreak.current_streak)!.color }}>
                      {tierForStreak(viewedStreak.current_streak)!.name}
                    </span>
                  )}
                </div>
                {viewedStreak ? (
                  <div className="mt-2 flex items-center gap-5">
                    <div className="flex items-baseline gap-1.5">
                      <span className="font-display text-3xl font-bold text-white">{viewedStreak.current_streak}</span>
                      <span className="text-xs text-ink-300">day streak</span>
                    </div>
                    <div className="text-xs text-ink-300">
                      <p>Longest: {viewedStreak.longest_streak} days</p>
                      <p>Total active: {viewedStreak.total_days} days</p>
                    </div>
                  </div>
                ) : (
                  <p className="mt-1.5 text-sm text-ink-300">No flame lit yet — daily visits build the streak.</p>
                )}
              </div>

              {/* Badges */}
              {viewedBadges.length > 0 && (
                <div className="mt-4">
                  <div className="flex flex-wrap items-center gap-2">
                    {viewedBadges.slice(0, 6).map((b) => {
                      const meta = BADGES[b.badge_key];
                      return (
                        <span key={b.badge_key} title={meta?.description || b.badge_key} className="chip border border-gold-500/30 bg-gold-500/10 text-xs text-gold-300">
                          {meta?.icon || '🏅'} {meta?.label || b.badge_key}
                        </span>
                      );
                    })}
                    {viewedBadges.length > 6 && <span className="text-xs text-ink-400">+{viewedBadges.length - 6} more</span>}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </Panel>

      <div className="flex gap-1 rounded-lg border border-white/5 bg-ink-900/60 p-1">
        {(['overview', 'activity'] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`flex-1 rounded-md px-4 py-2 text-xs font-semibold uppercase tracking-wider transition-colors ${
              tab === t ? 'bg-gold-500/15 text-gold-200' : 'text-ink-300 hover:text-white'
            }`}
          >
            {t}
          </button>
        ))}
        {isOwnProfile && (
          <button
            onClick={() => setTab('files')}
            className={`flex-1 rounded-md px-4 py-2 text-xs font-semibold uppercase tracking-wider transition-colors ${
              tab === 'files' ? 'bg-gold-500/15 text-gold-200' : 'text-ink-300 hover:text-white'
            }`}
          >
            files
          </button>
        )}
      </div>

      {tab === 'overview' && (
        <Panel>
          <PanelHeader title="Presence" subtitle="Discord status" icon={<Radio className="h-4 w-4" />} />
          <div className="space-y-4 p-5">
            <div className="flex items-center justify-between">
              <span className="text-sm text-ink-300">Current status</span>
              <StatusBadge status={discordStatus} />
            </div>
            <div className="flex items-center justify-between text-sm">
              <span className="text-ink-300">Discord account</span>
              <span className={`text-xs font-semibold ${activeProfile.discord_connected ? 'text-emerald-300' : 'text-ink-400'}`}>
                {activeProfile.discord_connected ? 'Connected' : 'Not linked'}
              </span>
            </div>
            {!activeProfile.discord_connected && (
              <p className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-2.5 text-[11px] text-amber-200/80">
                Discord integration requires authorized bot setup. Status will appear here once connected.
              </p>
            )}
          </div>
        </Panel>
      )}

      {tab === 'activity' && (
        <Panel>
          <PanelHeader title="Member Activity" subtitle="Recent records" icon={<Star className="h-4 w-4" />} />
          <div className="divide-y divide-white/5">
            {loadingActivity ? (
              <div className="flex justify-center py-8">
                <Loader2 className="h-5 w-5 animate-spin text-gold-500" />
              </div>
            ) : activity.length === 0 ? (
              <EmptyState icon={<Star className="h-6 w-6" />} title="No activity yet" subtitle="Community activity will appear here." />
            ) : activity.map((a) => (
              <div key={a.id} className="flex items-start gap-3 px-5 py-3.5">
                <div className="mt-0.5 flex h-8 w-8 items-center justify-center rounded-lg bg-gold-500/10 text-gold-400">
                  <Star className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-white">{a.label}</p>
                  <p className="text-xs text-ink-300">{a.detail}</p>
                </div>
                <span className="shrink-0 font-mono text-[11px] text-ink-400">{new Date(a.created_at).toLocaleDateString()}</span>
              </div>
            ))}
          </div>
        </Panel>
      )}

      {tab === 'files' && isOwnProfile && (
        <Panel>
          <PanelHeader title="Profile Images" subtitle="Upload or replace your avatar and cover photo" icon={<ImageIcon className="h-4 w-4" />} />
          <div className="space-y-5 p-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
              <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-full border border-white/10 bg-ink-900">
                {profile?.avatar_url ? (
                  <img src={profile.avatar_url} alt="Avatar" className="h-full w-full object-cover" />
                ) : (
                  <Avatar initials={profile?.avatar_initials || 'LR'} accent={profile?.accent || '#d4a017'} status="online" size="md" ring={false} />
                )}
              </div>
              <div className="flex-1">
                <p className="text-sm font-semibold text-white">Profile Picture</p>
                <p className="text-xs text-ink-400">JPG, PNG or GIF. Max 5MB.</p>
                <label className="mt-2 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-gold-500/30 bg-transparent px-4 py-2 text-xs font-semibold text-gold-300 transition-all hover:bg-gold-500/10">
                  {uploadingAvatar ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <><Upload className="h-3.5 w-3.5" /> Upload Picture</>}
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImageUpload(f, 'avatar'); }} />
                </label>
              </div>
            </div>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
              <div className="flex h-20 w-32 items-center justify-center overflow-hidden rounded-lg border border-white/10 bg-ink-900">
                {profile?.cover_url ? (
                  <img src={profile.cover_url} alt="Cover" className="h-full w-full object-cover" />
                ) : (
                  <span className="text-xs text-ink-500">No cover</span>
                )}
              </div>
              <div className="flex-1">
                <p className="text-sm font-semibold text-white">Cover Photo</p>
                <p className="text-xs text-ink-400">JPG or PNG. Max 5MB.</p>
                <label className="mt-2 inline-flex cursor-pointer gap-2 cursor-pointer items-center gap-2 rounded-lg border border-gold-500/30 bg-transparent px-4 py-2 text-xs font-semibold text-gold-300 transition-all hover:bg-gold-500/10">
                  {uploadingCover ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <><Upload className="h-3.5 w-3.5" /> Upload Cover</>}
                  <input type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleImageUpload(f, 'cover'); }} />
                </label>
              </div>
            </div>
          </div>
        </Panel>
      )}
    </div>
  );
}

function InfoChip({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-lg border border-white/5 bg-ink-900/50 p-3">
      <p className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-ink-400">
        {icon} {label}
      </p>
      <p className="mt-1 truncate text-sm font-semibold text-white">{value}</p>
    </div>
  );
}
