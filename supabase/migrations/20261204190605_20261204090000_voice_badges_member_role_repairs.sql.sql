/*
# Voice room cleanup, complete streak achievements, and Member role rename

1. Purpose
- Adds server-enforced join and leave operations for voice rooms so a member cannot remain stuck in an old active room session.
- Expands permanent streak achievement awards to the milestone set represented by the existing streak design, while preserving all already-earned badges.
- Renames the visible default role from `Normal Member` to `Member` without changing any administrative role, permission, hierarchy, account, or profile identity.

2. Modified data
- `call_participants` and `call_signaling`: new authenticated-only RPCs close a caller's previous active room participation and clear their old signaling messages before joining or leaving.
- `member_badges`: existing unique awards are preserved; missing awards are backfilled only when the stored streak already qualifies.
- `chat_messages.role` and `live_chat_messages.role`: default and existing visible member labels use `Member`.
- `auth.users.raw_app_meta_data`: role-reading fallback is changed to `Member` by the role RPC definition; no account is created or removed.

3. Security
- Voice RPCs derive the actor from `auth.uid()`, validate the target room, use a fixed `search_path`, and are callable only by authenticated users.
- `ensure_badge` can only award a badge to the current authenticated member and is no longer remotely callable; only `touch_streak` invokes it.
- No RLS policy is disabled. No new table is exposed.

4. Important notes
- This migration is additive and idempotent.
- Existing streak progress and existing badge rows are not reset.
- Voice cleanup removes only stale signaling records and marks the caller's own old participation rows as left; it does not remove member accounts or community content.
*/

CREATE OR REPLACE FUNCTION public.call_join_room(p_room_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_participant uuid;
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.call_rooms WHERE id = p_room_id AND status = 'active') THEN
    RAISE EXCEPTION 'Room is not available';
  END IF;

  UPDATE public.call_participants
  SET left_at = now()
  WHERE user_id = v_user AND left_at IS NULL;

  DELETE FROM public.call_signaling
  WHERE from_user_id = v_user OR to_user_id = v_user;

  INSERT INTO public.call_participants (room_id, user_id, muted, video_on)
  VALUES (p_room_id, v_user, false, false)
  RETURNING id INTO v_participant;

  RETURN v_participant;
END;
$$;

CREATE OR REPLACE FUNCTION public.call_leave_room()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
BEGIN
  IF v_user IS NULL THEN RETURN; END IF;
  UPDATE public.call_participants
  SET left_at = now()
  WHERE user_id = v_user AND left_at IS NULL;
  DELETE FROM public.call_signaling
  WHERE from_user_id = v_user OR to_user_id = v_user;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.call_join_room(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.call_join_room(uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.call_leave_room() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.call_leave_room() TO authenticated;

ALTER TABLE public.chat_messages ALTER COLUMN role SET DEFAULT 'Member';
ALTER TABLE public.live_chat_messages ALTER COLUMN role SET DEFAULT 'Member';
UPDATE public.chat_messages SET role = 'Member' WHERE role = 'Normal Member';
UPDATE public.live_chat_messages SET role = 'Member' WHERE role = 'Normal Member';

CREATE OR REPLACE FUNCTION public.get_user_role(target_user uuid)
RETURNS text
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
  SELECT COALESCE(
    (SELECT raw_app_meta_data ->> 'role' FROM auth.users WHERE id = target_user),
    'Member'
  );
$$;

REVOKE EXECUTE ON FUNCTION public.get_user_role(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_user_role(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.ensure_badge(p_user uuid, p_key text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR p_user IS NULL OR p_user <> auth.uid() THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;
  INSERT INTO public.member_badges (user_id, badge_key)
  VALUES (p_user, p_key)
  ON CONFLICT (user_id, badge_key) DO NOTHING;
  IF FOUND THEN
    INSERT INTO public.streak_events (user_id, kind, detail)
    VALUES (p_user, 'badge', 'Earned the ' || p_key || ' badge');
    INSERT INTO public.notifications (user_id, type, title, body, link, category)
    VALUES (p_user, 'badge', 'New achievement badge', 'You earned the ' || p_key || ' badge!', 'streaks', 'streak');
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.ensure_badge(uuid, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.touch_streak()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user uuid := auth.uid();
  v_today date := (now() AT TIME ZONE 'utc')::date;
  v_last date;
  v_streak integer;
  v_longest integer;
  v_total integer;
  v_freezes integer;
  v_grace date;
  v_used_grace boolean := false;
  v_used_freeze boolean := false;
BEGIN
  IF v_user IS NULL THEN RETURN 0; END IF;
  INSERT INTO public.member_streaks (user_id) VALUES (v_user) ON CONFLICT (user_id) DO NOTHING;
  SELECT last_active_date, current_streak, longest_streak, total_days, freezes, grace_used_date
  INTO v_last, v_streak, v_longest, v_total, v_freezes, v_grace
  FROM public.member_streaks WHERE user_id = v_user FOR UPDATE;
  IF v_last = v_today THEN RETURN v_streak; END IF;
  IF v_last IS NULL OR v_last = v_today - 1 THEN
    v_streak := v_streak + 1;
  ELSIF v_last = v_today - 2 AND (v_grace IS NULL OR v_grace < v_last + 1) THEN
    v_used_grace := true;
    v_streak := v_streak + 1;
  ELSIF v_freezes > 0 THEN
    v_used_freeze := true;
    v_freezes := v_freezes - 1;
    v_streak := v_streak + 1;
  ELSE
    v_streak := 1;
  END IF;
  IF v_used_grace THEN
    UPDATE public.member_streaks SET grace_used_date = v_today - 1 WHERE user_id = v_user;
    INSERT INTO public.streak_events (user_id, kind, detail) VALUES (v_user, 'grace', 'Grace period protected your flame on ' || (v_today - 1));
    INSERT INTO public.notifications (user_id, type, title, body, link, category) VALUES (v_user, 'streak', 'Streak protected', 'Your grace period protected your streak. Keep visiting to grow your flame!', 'streaks', 'streak');
  END IF;
  IF v_used_freeze THEN
    INSERT INTO public.streak_events (user_id, kind, detail) VALUES (v_user, 'freeze', 'A streak freeze was used to save your flame');
    INSERT INTO public.notifications (user_id, type, title, body, link, category) VALUES (v_user, 'streak', 'Freeze used', 'A streak freeze protected your flame today.', 'streaks', 'streak');
  END IF;
  v_total := v_total + 1;
  v_longest := GREATEST(v_longest, v_streak);
  UPDATE public.member_streaks
  SET current_streak = v_streak, longest_streak = v_longest, total_days = v_total,
      freezes = v_freezes, last_active_date = v_today, messages_today = 0,
      reactions_today = 0, updated_at = now()
  WHERE user_id = v_user;
  INSERT INTO public.streak_events (user_id, kind, detail) VALUES (v_user, 'visit', 'Day ' || v_streak || ' of your flame');
  IF v_streak >= 1 THEN PERFORM public.ensure_badge(v_user, 'kindling'); END IF;
  IF v_streak >= 3 THEN PERFORM public.ensure_badge(v_user, 'spark'); END IF;
  IF v_streak >= 7 THEN PERFORM public.ensure_badge(v_user, 'steady-flame'); END IF;
  IF v_streak >= 14 THEN PERFORM public.ensure_badge(v_user, 'campfire'); END IF;
  IF v_streak >= 30 THEN PERFORM public.ensure_badge(v_user, 'cold-ember'); END IF;
  IF v_streak >= 60 THEN PERFORM public.ensure_badge(v_user, 'inferno'); END IF;
  IF v_streak >= 100 THEN PERFORM public.ensure_badge(v_user, 'amethyst-storm'); END IF;
  IF v_streak >= 180 THEN PERFORM public.ensure_badge(v_user, 'eternal-flame'); END IF;
  IF v_streak >= 365 THEN PERFORM public.ensure_badge(v_user, 'immortal'); END IF;
  RETURN v_streak;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.touch_streak() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.touch_streak() TO authenticated;

INSERT INTO public.member_badges (user_id, badge_key)
SELECT s.user_id, b.badge_key
FROM public.member_streaks s
CROSS JOIN (VALUES
  ('kindling', 1), ('spark', 3), ('steady-flame', 7), ('campfire', 14),
  ('cold-ember', 30), ('inferno', 60), ('amethyst-storm', 100),
  ('eternal-flame', 180), ('immortal', 365)
) AS b(badge_key, min_days)
WHERE s.current_streak >= b.min_days
ON CONFLICT (user_id, badge_key) DO NOTHING;
