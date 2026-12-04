/*
# Community Platform: thread statuses, prefixes, customizable application forms, and staff-reviewed submissions

1. Purpose
- Extends the existing community thread system (forum_threads) so staff can mark threads with review statuses, display prefixes, pin them, and publish customizable application formats (Loan Requests, Loan Offers, Support applications, Complaints).
- Adds a submissions table so members can fill a published format inside a thread and staff can review, respond, and set a result. No fake data is inserted; every table stays empty until real content is created by authorized staff.

2. Modified tables
- `forum_threads` — new columns (all additive, nothing removed):
  - `category` (text, default 'general') — which platform area the thread belongs to (announcement, rules, news, loan-rules, loan-request, loan-offer, support, complaints-member, complaints-admin).
  - `status` (text, default 'open') — review workflow: open, under_review, reviewed, denied. Separate from locking.
  - `prefix` (text, default '') — display prefix: important, information, rules, or empty.
  - `pinned` (boolean, default false) — staff-pinned threads.
  - `form_schema` (jsonb, nullable) — definition of a customizable application format: an array of fields with key, label, type (text, textarea, select, number), required flag, and options for select fields.
  - `is_form_template` (boolean, default false) — when true, members can submit the format.
  - `deleted_at`, `deleted_by` — soft-delete support so thread deletion never loses records.
- New CHECK constraints guard status, prefix, and category values.
- The thread SELECT policy now hides soft-deleted threads.

3. New tables
- `forum_form_submissions`
  - `id`, `thread_id` (the format thread), `submitter_id` (defaults to the signed-in member).
  - `answers` (jsonb) — validated answers keyed by the format field keys.
  - `status` (under_review, reviewed, denied) — mirrors the exact badge set.
  - `staff_response` (text), `reviewed_by`, `reviewed_at` — staff review trail.
  - `reference` (text, unique) — human-readable tracking reference (for example LRG-LOAN-XXXXXXXX).
  - One active submission per member per format (unique index), preventing duplicate spam.

4. Security
- RLS is enabled on the new table; SELECT is restricted to the submitter and to moderators/administrators (privacy for complaints).
- Browser clients get SELECT-only grants; every write goes through SECURITY DEFINER functions that re-check locks, roles, and field requirements server-side:
  - `forum_publish_thread` — create a thread with category/prefix/form format (prefix forced empty for non-staff).
  - `forum_edit_thread`, `forum_delete_thread` — author or moderator; deletion is soft.
  - `forum_set_thread_status`, `forum_set_thread_prefix`, `forum_set_thread_pinned` — moderators and administrators only.
  - `forum_update_form_schema` — thread author or moderator; schema is fully validated server-side.
  - `forum_submit_form` — any signed-in member; validates required answers, lengths, and value shapes against the published format; blocked when the section or thread is locked; generates the tracking reference server-side.
  - `forum_set_submission_status` — moderators and administrators; sets status, response, reviewer, and review time.
- All functions run with a fixed search_path, are revoked from PUBLIC/anon, and granted to authenticated only.

5. Important notes
- Fully additive and idempotent: safe to re-run, no data is updated, deleted, or copied.
- Existing threads keep working: new columns have defaults ('general', 'open', empty prefix, not pinned, not a format).
*/

-- =============================================================
-- 1. ADDITIVE COLUMNS ON FORUM_THREADS
-- =============================================================
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'forum_threads' AND column_name = 'category') THEN
    ALTER TABLE public.forum_threads ADD COLUMN category text NOT NULL DEFAULT 'general';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'forum_threads' AND column_name = 'status') THEN
    ALTER TABLE public.forum_threads ADD COLUMN status text NOT NULL DEFAULT 'open';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'forum_threads' AND column_name = 'prefix') THEN
    ALTER TABLE public.forum_threads ADD COLUMN prefix text NOT NULL DEFAULT '';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'forum_threads' AND column_name = 'pinned') THEN
    ALTER TABLE public.forum_threads ADD COLUMN pinned boolean NOT NULL DEFAULT false;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'forum_threads' AND column_name = 'form_schema') THEN
    ALTER TABLE public.forum_threads ADD COLUMN form_schema jsonb;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'forum_threads' AND column_name = 'is_form_template') THEN
    ALTER TABLE public.forum_threads ADD COLUMN is_form_template boolean NOT NULL DEFAULT false;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'forum_threads' AND column_name = 'deleted_at') THEN
    ALTER TABLE public.forum_threads ADD COLUMN deleted_at timestamptz;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'forum_threads' AND column_name = 'deleted_by') THEN
    ALTER TABLE public.forum_threads ADD COLUMN deleted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'forum_threads_status_check' AND conrelid = 'public.forum_threads'::regclass) THEN
    ALTER TABLE public.forum_threads ADD CONSTRAINT forum_threads_status_check
      CHECK (status IN ('open', 'under_review', 'reviewed', 'denied'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'forum_threads_prefix_check' AND conrelid = 'public.forum_threads'::regclass) THEN
    ALTER TABLE public.forum_threads ADD CONSTRAINT forum_threads_prefix_check
      CHECK (prefix IN ('', 'important', 'information', 'rules'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'forum_threads_category_check' AND conrelid = 'public.forum_threads'::regclass) THEN
    ALTER TABLE public.forum_threads ADD CONSTRAINT forum_threads_category_check
      CHECK (category IN ('general', 'announcement', 'rules', 'news', 'loan-rules', 'loan-request', 'loan-offer', 'support', 'complaints-member', 'complaints-admin'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_forum_threads_category ON public.forum_threads(category, last_post_at DESC);
CREATE INDEX IF NOT EXISTS idx_forum_threads_status ON public.forum_threads(status) WHERE status <> 'open';

-- Soft-deleted threads disappear from reads; the row and its history stay in the database.
DROP POLICY IF EXISTS "forum_threads_select_auth" ON public.forum_threads;
CREATE POLICY "forum_threads_select_auth" ON public.forum_threads FOR SELECT
TO authenticated USING (deleted_at IS NULL);

-- =============================================================
-- 2. FORM SUBMISSIONS TABLE
-- =============================================================
CREATE TABLE IF NOT EXISTS public.forum_form_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES public.forum_threads(id) ON DELETE CASCADE,
  submitter_id uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE RESTRICT,
  answers jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'under_review',
  staff_response text NOT NULL DEFAULT '',
  reference text NOT NULL UNIQUE,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT forum_form_submissions_status_check CHECK (status IN ('under_review', 'reviewed', 'denied'))
);

CREATE INDEX IF NOT EXISTS idx_form_submissions_thread ON public.forum_form_submissions(thread_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_form_submissions_submitter ON public.forum_form_submissions(submitter_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_form_submissions_status ON public.forum_form_submissions(status) WHERE status = 'under_review';

-- One active submission per member per format.
CREATE UNIQUE INDEX IF NOT EXISTS idx_form_submissions_once_per_member
  ON public.forum_form_submissions(thread_id, submitter_id);

ALTER TABLE public.forum_form_submissions ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.forum_form_submissions TO authenticated;

-- Submitters see only their own submissions; moderators and administrators see all (complaint privacy).
DROP POLICY IF EXISTS "form_submissions_select_own_or_staff" ON public.forum_form_submissions;
CREATE POLICY "form_submissions_select_own_or_staff" ON public.forum_form_submissions FOR SELECT
TO authenticated USING (
  submitter_id = auth.uid() OR public.is_moderator_or_above()
);

-- =============================================================
-- 3. FORM SCHEMA VALIDATION HELPER
-- =============================================================
CREATE OR REPLACE FUNCTION public.forum_validate_form_schema(p_schema jsonb)
RETURNS text[]
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  v_fields jsonb;
  v_field jsonb;
  v_keys text[] := '{}';
  v_key text;
  v_label text;
  v_type text;
  v_required boolean;
  v_options jsonb;
  v_option jsonb;
  v_count integer := 0;
BEGIN
  IF p_schema IS NULL THEN RETURN '{}'; END IF;
  IF jsonb_typeof(p_schema) <> 'array' THEN RAISE EXCEPTION 'Application format must be a list of fields'; END IF;
  IF jsonb_array_length(p_schema) > 30 THEN RAISE EXCEPTION 'Application format cannot have more than 30 fields'; END IF;

  FOR v_field IN SELECT * FROM jsonb_array_elements(p_schema) LOOP
    v_count := v_count + 1;
    IF jsonb_typeof(v_field) <> 'object' THEN RAISE EXCEPTION 'Field % must be an object', v_count; END IF;

    v_key := v_field->>'key';
    IF v_key IS NULL OR v_key !~ '^[a-z0-9_-]{1,60}$' THEN RAISE EXCEPTION 'Field % has an invalid key', v_count; END IF;
    IF v_key = ANY(v_keys) THEN RAISE EXCEPTION 'Field key "%" is used twice', v_key; END IF;
    v_keys := v_keys || v_key;

    v_label := v_field->>'label';
    IF v_label IS NULL OR length(trim(v_label)) < 1 OR length(v_label) > 120 THEN RAISE EXCEPTION 'Field % needs a label of 1 to 120 characters', v_count; END IF;

    v_type := coalesce(v_field->>'type', 'text');
    IF v_type NOT IN ('text', 'textarea', 'select', 'number') THEN RAISE EXCEPTION 'Field "%" has an unsupported type', v_label; END IF;

    v_required := coalesce((v_field->>'required')::boolean, false);

    IF v_type = 'select' THEN
      v_options := v_field->'options';
      IF v_options IS NULL OR jsonb_typeof(v_options) <> 'array' OR jsonb_array_length(v_options) < 2 OR jsonb_array_length(v_options) > 20 THEN
        RAISE EXCEPTION 'Select field "%" needs between 2 and 20 options', v_label;
      END IF;
      FOR v_option IN SELECT * FROM jsonb_array_elements(v_options) LOOP
        IF jsonb_typeof(v_option) <> 'string' OR length(trim(v_option#>>'{}')) < 1 OR length(v_option#>>'{}') > 120 THEN
          RAISE EXCEPTION 'Select field "%" has an invalid option', v_label;
        END IF;
      END LOOP;
    END IF;

    IF v_required IS NULL THEN RAISE EXCEPTION 'Field "%" has an invalid required flag', v_label; END IF;
  END LOOP;

  RETURN v_keys;
END;
$$;

-- =============================================================
-- 4. THREAD LIFECYCLE FUNCTIONS
-- =============================================================
CREATE OR REPLACE FUNCTION public.forum_publish_thread(
  p_section_id uuid,
  p_title text,
  p_body text,
  p_category text DEFAULT 'general',
  p_prefix text DEFAULT '',
  p_is_form_template boolean DEFAULT false,
  p_form_schema jsonb DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
  v_locked boolean;
  v_staff boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT is_locked INTO v_locked FROM public.forum_sections WHERE id = p_section_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Community section not found'; END IF;
  IF v_locked THEN RAISE EXCEPTION 'This community section is locked'; END IF;
  IF length(trim(coalesce(p_title, ''))) < 3 OR length(trim(p_title)) > 180 THEN RAISE EXCEPTION 'Thread title must be between 3 and 180 characters'; END IF;
  IF length(trim(coalesce(p_body, ''))) < 1 OR length(p_body) > 20000 THEN RAISE EXCEPTION 'Thread content must be between 1 and 20000 characters'; END IF;

  IF p_category NOT IN ('general', 'announcement', 'rules', 'news', 'loan-rules', 'loan-request', 'loan-offer', 'support', 'complaints-member', 'complaints-admin') THEN
    RAISE EXCEPTION 'Unknown thread category';
  END IF;

  v_staff := public.is_moderator_or_above();
  IF coalesce(p_prefix, '') <> '' AND NOT v_staff THEN
    RAISE EXCEPTION 'Only staff can assign a thread prefix';
  END IF;

  IF p_is_form_template THEN
    PERFORM public.forum_validate_form_schema(p_form_schema);
  END IF;

  INSERT INTO public.forum_threads (section_id, title, body, author_id, category, prefix, is_form_template, form_schema)
  VALUES (
    p_section_id, trim(p_title), trim(p_body), auth.uid(),
    p_category,
    CASE WHEN v_staff THEN coalesce(p_prefix, '') ELSE '' END,
    p_is_form_template,
    CASE WHEN p_is_form_template THEN p_form_schema ELSE NULL END
  )
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.forum_edit_thread(p_thread_id uuid, p_title text, p_body text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_author uuid;
  v_thread_locked boolean;
  v_section_locked boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT t.author_id, t.is_locked, s.is_locked INTO v_author, v_thread_locked, v_section_locked
  FROM public.forum_threads t JOIN public.forum_sections s ON s.id = t.section_id
  WHERE t.id = p_thread_id AND t.deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Community thread not found'; END IF;
  IF v_author <> auth.uid() AND NOT public.is_moderator_or_above() THEN RAISE EXCEPTION 'Only the author or staff can edit this thread'; END IF;
  IF (v_thread_locked OR v_section_locked) AND NOT public.is_moderator_or_above() THEN RAISE EXCEPTION 'This discussion is locked'; END IF;
  IF length(trim(coalesce(p_title, ''))) < 3 OR length(trim(p_title)) > 180 THEN RAISE EXCEPTION 'Thread title must be between 3 and 180 characters'; END IF;
  IF length(trim(coalesce(p_body, ''))) < 1 OR length(p_body) > 20000 THEN RAISE EXCEPTION 'Thread content must be between 1 and 20000 characters'; END IF;
  UPDATE public.forum_threads SET title = trim(p_title), body = trim(p_body), updated_at = now() WHERE id = p_thread_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.forum_delete_thread(p_thread_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_author uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT author_id INTO v_author FROM public.forum_threads WHERE id = p_thread_id AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Community thread not found'; END IF;
  IF v_author <> auth.uid() AND NOT public.is_moderator_or_above() THEN RAISE EXCEPTION 'Only the author or staff can delete this thread'; END IF;
  UPDATE public.forum_threads SET deleted_at = now(), deleted_by = auth.uid(), updated_at = now() WHERE id = p_thread_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.forum_set_thread_status(p_thread_id uuid, p_status text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_moderator_or_above() THEN RAISE EXCEPTION 'Only staff can change review status'; END IF;
  IF p_status NOT IN ('open', 'under_review', 'reviewed', 'denied') THEN RAISE EXCEPTION 'Unknown review status'; END IF;
  UPDATE public.forum_threads SET status = p_status, updated_at = now() WHERE id = p_thread_id AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Community thread not found'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.forum_set_thread_prefix(p_thread_id uuid, p_prefix text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_moderator_or_above() THEN RAISE EXCEPTION 'Only staff can change thread prefixes'; END IF;
  IF coalesce(p_prefix, '') NOT IN ('', 'important', 'information', 'rules') THEN RAISE EXCEPTION 'Unknown prefix'; END IF;
  UPDATE public.forum_threads SET prefix = p_prefix, updated_at = now() WHERE id = p_thread_id AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Community thread not found'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.forum_set_thread_pinned(p_thread_id uuid, p_pinned boolean)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_moderator_or_above() THEN RAISE EXCEPTION 'Only staff can pin threads'; END IF;
  UPDATE public.forum_threads SET pinned = p_pinned, updated_at = now() WHERE id = p_thread_id AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Community thread not found'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.forum_update_form_schema(p_thread_id uuid, p_form_schema jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_author uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT author_id INTO v_author FROM public.forum_threads WHERE id = p_thread_id AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Community thread not found'; END IF;
  IF v_author <> auth.uid() AND NOT public.is_moderator_or_above() THEN RAISE EXCEPTION 'Only the author or staff can edit this application format'; END IF;
  IF p_form_schema IS NOT NULL AND jsonb_array_length(p_form_schema) = 0 THEN
    RAISE EXCEPTION 'Publish a format with at least one field, or turn the format off';
  END IF;
  PERFORM public.forum_validate_form_schema(p_form_schema);
  UPDATE public.forum_threads
  SET form_schema = p_form_schema, is_form_template = (p_form_schema IS NOT NULL), updated_at = now()
  WHERE id = p_thread_id;
END;
$$;

-- =============================================================
-- 5. SUBMISSION WORKFLOW FUNCTIONS
-- =============================================================
CREATE OR REPLACE FUNCTION public.forum_submit_form(p_thread_id uuid, p_answers jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_thread public.forum_threads;
  v_section_locked boolean;
  v_schema jsonb;
  v_field jsonb;
  v_key text;
  v_type text;
  v_required boolean;
  v_val text;
  v_clean jsonb := '{}'::jsonb;
  v_ref text;
  v_ref_prefix text;
  v_attempts integer := 0;
  v_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT t.*, s.is_locked INTO v_thread
  FROM public.forum_threads t JOIN public.forum_sections s ON s.id = t.section_id
  WHERE t.id = p_thread_id AND t.deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Community thread not found'; END IF;
  IF v_thread.is_locked OR v_section_locked IS NULL AND v_thread.is_locked THEN
    -- fallthrough handled below
  END IF;
  SELECT s.is_locked INTO v_section_locked FROM public.forum_sections s WHERE s.id = v_thread.section_id;
  IF v_thread.is_locked OR coalesce(v_section_locked, false) THEN RAISE EXCEPTION 'This discussion is locked'; END IF;
  IF NOT v_thread.is_form_template OR v_thread.form_schema IS NULL THEN RAISE EXCEPTION 'This thread does not accept applications'; END IF;

  v_schema := v_thread.form_schema;
  FOR v_field IN SELECT * FROM jsonb_array_elements(v_schema) LOOP
    v_key := v_field->>'key';
    v_type := coalesce(v_field->>'type', 'text');
    v_required := coalesce((v_field->>'required')::boolean, false);
    v_val := trim(coalesce(p_answers ->> v_key, ''));
    IF length(v_val) > 5000 THEN RAISE EXCEPTION 'Answer for "%" is too long', v_field->>'label'; END IF;
    IF v_required AND v_val = '' THEN RAISE EXCEPTION 'Please fill in the required field "%"', v_field->>'label'; END IF;
    IF v_type = 'number' AND v_val <> '' AND v_val !~ '^[0-9]+(\.[0-9]+)?$' THEN
      RAISE EXCEPTION 'Field "%" expects a number', v_field->>'label';
    END IF;
    IF v_val <> '' THEN
      v_clean := jsonb_set(v_clean, ARRAY[v_key], to_jsonb(v_val));
    END IF;
  END LOOP;

  v_ref_prefix := CASE v_thread.category
    WHEN 'loan-request' THEN 'LRG-LOAN-'
    WHEN 'loan-offer' THEN 'LRG-OFFER-'
    WHEN 'support' THEN 'LRG-SUP-'
    WHEN 'complaints-member' THEN 'LRG-MC-'
    WHEN 'complaints-admin' THEN 'LRG-AC-'
    ELSE 'LRG-REF-'
  END;

  LOOP
    v_attempts := v_attempts + 1;
    v_ref := v_ref_prefix || upper(left(replace(gen_random_uuid()::text, '-', ''), 8));
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.forum_form_submissions WHERE reference = v_ref) OR v_attempts > 5;
  END LOOP;

  INSERT INTO public.forum_form_submissions (thread_id, submitter_id, answers, reference)
  VALUES (p_thread_id, auth.uid(), v_clean, v_ref)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.forum_set_submission_status(p_submission_id uuid, p_status text, p_response text DEFAULT '')
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_moderator_or_above() THEN RAISE EXCEPTION 'Only staff can review submissions'; END IF;
  IF p_status NOT IN ('under_review', 'reviewed', 'denied') THEN RAISE EXCEPTION 'Unknown submission status'; END IF;
  IF length(coalesce(p_response, '')) > 4000 THEN RAISE EXCEPTION 'Staff response is too long'; END IF;
  UPDATE public.forum_form_submissions
  SET status = p_status,
      staff_response = left(trim(coalesce(p_response, '')), 4000),
      reviewed_by = auth.uid(),
      reviewed_at = CASE WHEN p_status = 'under_review' THEN NULL ELSE now() END,
      updated_at = now()
  WHERE id = p_submission_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Submission not found'; END IF;
END;
$$;

-- =============================================================
-- 6. FUNCTION EXECUTE PERMISSIONS
-- =============================================================
REVOKE EXECUTE ON FUNCTION public.forum_validate_form_schema(jsonb) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.forum_publish_thread(uuid, text, text, text, text, boolean, jsonb) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.forum_edit_thread(uuid, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.forum_delete_thread(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.forum_set_thread_status(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.forum_set_thread_prefix(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.forum_set_thread_pinned(uuid, boolean) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.forum_update_form_schema(uuid, jsonb) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.forum_submit_form(uuid, jsonb) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.forum_set_submission_status(uuid, text, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.forum_validate_form_schema(jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.forum_publish_thread(uuid, text, text, text, text, boolean, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.forum_edit_thread(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.forum_delete_thread(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.forum_set_thread_status(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.forum_set_thread_prefix(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.forum_set_thread_pinned(uuid, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.forum_update_form_schema(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.forum_submit_form(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.forum_set_submission_status(uuid, text, text) TO authenticated;
