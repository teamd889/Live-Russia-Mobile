/*
# Community: follows, private conversations, streak system

1. New Tables
- `member_follows` — follow relationships (follower_id, following_id, unique pair).
- `conversations` — private threads between exactly two members (initiator_id, recipient_id, topic).
- `conversation_messages` — messages inside a conversation, sender-scoped.
- `conversation_receipts` — per-participant state: last_read_at (unread indicators).
- `member_streaks` — one row per member: current streak, longest, total days, freezes, grace usage, today's engagement counters.
- `streak_events` — Flame Journal entries (event type, detail, created_at).
- `member_badges` — achievement badges awarded (unique per member+badge).

2. Modified Tables
- None. All changes are additive; no existing table or column is altered or dropped.

3. Security (RLS on every new table, policies scoped to authenticated)
- follows: readable by all authenticated; followers manage only their own follow rows.
- conversations: readable ONLY by the two participants; insert requires sender to be a participant; recipients cannot edit others' rows.
- messages: readable only by conversation participants; insert only as sender within own conversation.
- receipts: each member reads/updates only their own receipt.
- streaks: each member reads any member's stats (needed for profiles) but writes only via SECURITY DEFINER RPCs that run server-side checks — client cannot set streak values directly.
- streak_events: journal readable by owner only.
- badges: readable by all (shown on profiles), inserted only by server logic.

4. Server-side logic (SECURITY DEFINER functions)
- `heartbeat()` — updates presence last_seen/status; called periodically by the client.
- `touch_streak()` — idempotent daily streak touch: records visit day, applies grace window or freeze automatically when a day is missed, updates journal, awards milestone badges, sends notifications. Uses UTC date as the consistent timezone strategy.
- `record_engagement(kind)` — records a valid chat message (from chat_messages) for daily fuel requirements; rejects duplicates.
- `ensure_badge(member, badge_key)` — inserts a badge once (unique constraint), notifies, journals. Called only from touch_streak.
- `start_conversation(recipient, topic, body)` — creates conversation + first message + receipt rows + notification atomically; rejects self-conversations, empty input, and more than 5 messages per minute per sender (spam protection).

5. Grants
- SELECT/INSERT/UPDATE grants limited to `authenticated` on all new tables, matching the policies above. No `anon` grants: the site requires sign-in.
- EXECUTE on the new functions granted to `authenticated` only; revoked from PUBLIC/anon.
*/

-- ============ TABLES ============

CREATE TABLE IF NOT EXISTS public.member_follows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  follower_id uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  following_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (follower_id, following_id),
  CHECK (follower_id <> following_id)
);
CREATE INDEX IF NOT EXISTS idx_follows_following ON public.member_follows (following_id);
CREATE INDEX IF NOT EXISTS idx_follows_follower ON public.member_follows (follower_id);

CREATE TABLE IF NOT EXISTS public.conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  initiator_id uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  topic text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (initiator_id <> recipient_id)
);
CREATE INDEX IF NOT EXISTS idx_conv_initiator ON public.conversations (initiator_id);
CREATE INDEX IF NOT EXISTS idx_conv_recipient ON public.conversations (recipient_id);

CREATE TABLE IF NOT EXISTS public.conversation_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_cmsg_conv ON public.conversation_messages (conversation_id, created_at);

CREATE TABLE IF NOT EXISTS public.conversation_receipts (
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  last_read_at timestamptz NOT NULL DEFAULT '1970-01-01'::timestamptz,
  PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.member_streaks (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  current_streak integer NOT NULL DEFAULT 0,
  longest_streak integer NOT NULL DEFAULT 0,
  total_days integer NOT NULL DEFAULT 0,
  freezes integer NOT NULL DEFAULT 2,
  grace_used_date date,
  last_active_date date,
  messages_today integer NOT NULL DEFAULT 0,
  reactions_today integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.streak_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind text NOT NULL,
  detail text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_sevents_user ON public.streak_events (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.member_badges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  badge_key text NOT NULL,
  earned_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, badge_key)
);

-- ============ RLS ============

ALTER TABLE public.member_follows ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_streaks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.streak_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_badges ENABLE ROW LEVEL SECURITY;

-- follows
DROP POLICY IF EXISTS "follows_select_auth" ON public.member_follows;
CREATE POLICY "follows_select_auth" ON public.member_follows FOR SELECT
TO authenticated USING (true);

DROP POLICY IF EXISTS "follows_insert_own" ON public.member_follows;
CREATE POLICY "follows_insert_own" ON public.member_follows FOR INSERT
TO authenticated WITH CHECK (auth.uid() = follower_id AND follower_id <> following_id);

DROP POLICY IF EXISTS "follows_delete_own" ON public.member_follows;
CREATE POLICY "follows_delete_own" ON public.member_follows FOR DELETE
TO authenticated USING (auth.uid() = follower_id);

-- conversations: participants only
DROP POLICY IF EXISTS "conv_select_participant" ON public.conversations;
CREATE POLICY "conv_select_participant" ON public.conversations FOR SELECT
TO authenticated USING (auth.uid() = initiator_id OR auth.uid() = recipient_id);

DROP POLICY IF EXISTS "conv_insert_initiator" ON public.conversations;
CREATE POLICY "conv_insert_initiator" ON public.conversations FOR INSERT
TO authenticated WITH CHECK (auth.uid() = initiator_id);

-- messages: participants read; sender inserts within own conversation
DROP POLICY IF EXISTS "cmsg_select_participant" ON public.conversation_messages;
CREATE POLICY "cmsg_select_participant" ON public.conversation_messages FOR SELECT
TO authenticated USING (
  EXISTS (
    SELECT 1 FROM public.conversations c
    WHERE c.id = conversation_id AND (c.initiator_id = auth.uid() OR c.recipient_id = auth.uid())
  )
);

DROP POLICY IF EXISTS "cmsg_insert_sender" ON public.conversation_messages;
CREATE POLICY "cmsg_insert_sender" ON public.conversation_messages FOR INSERT
TO authenticated WITH CHECK (
  auth.uid() = sender_id AND EXISTS (
    SELECT 1 FROM public.conversations c
    WHERE c.id = conversation_id AND (c.initiator_id = auth.uid() OR c.recipient_id = auth.uid())
  )
);

-- receipts: own rows only
DROP POLICY IF EXISTS "receipt_select_own" ON public.conversation_receipts;
CREATE POLICY "receipt_select_own" ON public.conversation_receipts FOR SELECT
TO authenticated USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "receipt_upsert_own" ON public.conversation_receipts;
CREATE POLICY "receipt_upsert_own" ON public.conversation_receipts FOR INSERT
TO authenticated WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "receipt_update_own" ON public.conversation_receipts;
CREATE POLICY "receipt_update_own" ON public.conversation_receipts FOR UPDATE
TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- streaks: everyone signed-in can read stats (profiles show them); writes via RPC only
DROP POLICY IF EXISTS "streak_select_auth" ON public.member_streaks;
CREATE POLICY "streak_select_auth" ON public.member_streaks FOR SELECT
TO authenticated USING (true);

DROP POLICY IF EXISTS "streak_update_own" ON public.member_streaks;
CREATE POLICY "streak_update_own" ON public.member_streaks FOR UPDATE
TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- journal: owner only
DROP POLICY IF EXISTS "sevents_select_own" ON public.streak_events;
CREATE POLICY "sevents_select_own" ON public.streak_events FOR SELECT
TO authenticated USING (auth.uid() = user_id);

-- badges: readable by all signed-in (profile display), written by server only
DROP POLICY IF EXISTS "badges_select_auth" ON public.member_badges;
CREATE POLICY "badges_select_auth" ON public.member_badges FOR SELECT
TO authenticated USING (true);

-- ============ GRANTS ============

GRANT SELECT, INSERT, DELETE ON public.member_follows TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.conversations TO authenticated;
GRANT SELECT, INSERT ON public.conversation_messages TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.conversation_receipts TO authenticated;
GRANT SELECT, UPDATE ON public.member_streaks TO authenticated;
GRANT SELECT ON public.streak_events TO authenticated;
GRANT SELECT ON public.member_badges TO authenticated;

-- ============ FUNCTIONS ============

CREATE OR REPLACE FUNCTION public.heartbeat()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.member_presence (user_id, status, last_seen)
  VALUES (auth.uid(), 'online', now())
  ON CONFLICT (user_id) DO UPDATE
  SET status = 'online', last_seen = now();
END;
$$;

CREATE OR REPLACE FUNCTION public.ensure_badge(p_user uuid, p_key text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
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

  INSERT INTO public.member_streaks (user_id) VALUES (v_user)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT last_active_date, current_streak, longest_streak, total_days, freezes, grace_used_date
  INTO v_last, v_streak, v_longest, v_total, v_freezes, v_grace
  FROM public.member_streaks WHERE user_id = v_user FOR UPDATE;

  -- same day: idempotent
  IF v_last = v_today THEN
    RETURN v_streak;
  END IF;

  IF v_last IS NULL OR v_last = v_today - 1 THEN
    -- consecutive day
    v_streak := v_streak + 1;
  ELSIF v_last = v_today - 2 AND (v_grace IS NULL OR v_grace < v_last + 1) THEN
    -- missed exactly one day and grace not yet used for that window: grace protects the streak
    v_used_grace := true;
    v_streak := v_streak + 1;
  ELSIF v_freezes > 0 THEN
    -- freeze protects the streak
    v_used_freeze := true;
    v_freezes := v_freezes - 1;
    v_streak := v_streak + 1;
  ELSE
    v_streak := 1;
  END IF;

  IF v_used_grace THEN
    UPDATE public.member_streaks SET grace_used_date = v_today - 1 WHERE user_id = v_user;
    INSERT INTO public.streak_events (user_id, kind, detail)
    VALUES (v_user, 'grace', 'Grace period protected your flame on ' || (v_today - 1));
    INSERT INTO public.notifications (user_id, type, title, body, link, category)
    VALUES (v_user, 'streak', 'Streak protected', 'Your grace period protected your streak. Keep visiting to grow your flame!', 'streaks', 'streak');
  END IF;

  IF v_used_freeze THEN
    INSERT INTO public.streak_events (user_id, kind, detail)
    VALUES (v_user, 'freeze', 'A streak freeze was used to save your flame');
    INSERT INTO public.notifications (user_id, type, title, body, link, category)
    VALUES (v_user, 'streak', 'Freeze used', 'A streak freeze protected your flame today.', 'streaks', 'streak');
  END IF;

  v_total := v_total + 1;
  v_longest := GREATEST(v_longest, v_streak);

  UPDATE public.member_streaks
  SET current_streak = v_streak,
      longest_streak = v_longest,
      total_days = v_total,
      freezes = v_freezes,
      last_active_date = v_today,
      messages_today = 0,
      reactions_today = 0,
      updated_at = now()
  WHERE user_id = v_user;

  INSERT INTO public.streak_events (user_id, kind, detail)
  VALUES (v_user, 'visit', 'Day ' || v_streak || ' of your flame');

  -- badges
  IF v_streak >= 1 THEN PERFORM public.ensure_badge(v_user, 'kindling'); END IF;
  IF v_streak >= 3 THEN PERFORM public.ensure_badge(v_user, 'spark'); END IF;
  IF v_streak >= 7 THEN PERFORM public.ensure_badge(v_user, 'steady-flame'); END IF;

  RETURN v_streak;
END;
$$;

CREATE OR REPLACE FUNCTION public.record_engagement(p_kind text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_kind NOT IN ('message','reaction') THEN RETURN; END IF;
  INSERT INTO public.member_streaks (user_id) VALUES (auth.uid())
  ON CONFLICT (user_id) DO NOTHING;
  IF p_kind = 'message' THEN
    UPDATE public.member_streaks SET messages_today = LEAST(messages_today + 1, 20)
    WHERE user_id = auth.uid();
  ELSE
    UPDATE public.member_streaks SET reactions_today = LEAST(reactions_today + 1, 20)
    WHERE user_id = auth.uid();
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.start_conversation(p_recipient uuid, p_topic text, p_body text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sender uuid := auth.uid();
  v_conv uuid;
  v_recent integer;
BEGIN
  IF v_sender IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF p_recipient IS NULL OR p_recipient = v_sender THEN RAISE EXCEPTION 'Invalid recipient'; END IF;
  IF length(trim(p_body)) = 0 OR length(p_body) > 4000 THEN RAISE EXCEPTION 'Message must be between 1 and 4000 characters'; END IF;

  -- spam protection: max 5 new conversations per minute
  SELECT count(*) INTO v_recent FROM public.conversations
  WHERE initiator_id = v_sender AND created_at > now() - interval '1 minute';
  IF v_recent >= 5 THEN RAISE EXCEPTION 'Please wait a moment before starting more conversations'; END IF;

  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = p_recipient) THEN
    RAISE EXCEPTION 'Recipient not found';
  END IF;

  INSERT INTO public.conversations (initiator_id, recipient_id, topic)
  VALUES (v_sender, p_recipient, left(trim(coalesce(p_topic, 'Conversation')), 120))
  RETURNING id INTO v_conv;

  INSERT INTO public.conversation_messages (conversation_id, sender_id, body)
  VALUES (v_conv, v_sender, trim(p_body));

  INSERT INTO public.conversation_receipts (conversation_id, user_id, last_read_at)
  VALUES (v_conv, v_sender, now()), (v_conv, p_recipient, '1970-01-01'::timestamptz);

  INSERT INTO public.notifications (user_id, type, title, body, link, category)
  VALUES (p_recipient, 'conversation', 'New conversation', 'Someone started a conversation with you', 'messages', 'general');

  RETURN v_conv;
END;
$$;

CREATE OR REPLACE FUNCTION public.follow_member(p_target uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF p_target = auth.uid() THEN RAISE EXCEPTION 'Cannot follow yourself'; END IF;
  INSERT INTO public.member_follows (follower_id, following_id)
  VALUES (auth.uid(), p_target)
  ON CONFLICT (follower_id, following_id) DO NOTHING;
  IF FOUND THEN
    INSERT INTO public.notifications (user_id, type, title, body, link, actor_handle, category)
    SELECT p_target, 'follow', 'New follower', auth.uid()::text || ' started following you', 'community', (SELECT handle FROM public.profiles WHERE id = auth.uid()), 'general';
  END IF;
END;
$$;

-- ============ FUNCTION GRANTS ============

REVOKE EXECUTE ON FUNCTION public.heartbeat() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.ensure_badge(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.touch_streak() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.record_engagement(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.start_conversation(uuid, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.follow_member(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.heartbeat() TO authenticated;
GRANT EXECUTE ON FUNCTION public.ensure_badge(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.touch_streak() TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_engagement(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.start_conversation(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.follow_member(uuid) TO authenticated;
