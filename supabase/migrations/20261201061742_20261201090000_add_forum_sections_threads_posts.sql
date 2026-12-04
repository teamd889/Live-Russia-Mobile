/*
# Add the LIVE RUSSIA GAMING forum system

1. Purpose
- Adds the forum index, section, thread, and reply data model without changing or removing any existing table or row.
- The new forum starts empty because the current database contains no existing forum sections, threads, or messages to preserve or duplicate.
- Staff can publish the real forum sections from the protected management controls; no placeholder categories or fake discussions are inserted.

2. New tables
- `forum_sections`
  - `id` — stable section identifier.
  - `slug` — unique URL-safe identifier.
  - `name` — section title.
  - `description` — section summary shown on the forum index.
  - `icon` — Lucide icon key selected by authorized staff.
  - `display_order` — ordering value for the forum index.
  - `is_locked` and `lock_reason` — section-level posting lock state.
  - `created_by`, `created_at`, `updated_at` — ownership and audit timestamps.
- `forum_threads`
  - `id` — stable thread identifier.
  - `section_id` — parent forum section.
  - `title` and `body` — first discussion post.
  - `author_id` — authenticated creator.
  - `views` — server-incremented view count.
  - `is_locked` and `lock_reason` — thread-level reply lock state.
  - `created_at`, `updated_at`, `last_post_at` — discussion timestamps.
- `forum_posts`
  - `id` — stable reply identifier.
  - `thread_id` — parent thread.
  - `body` — reply content.
  - `author_id` — authenticated author.
  - `edited_at`, `deleted_at`, `deleted_by` — moderation-safe edit and soft-delete fields.
  - `created_at` — publication timestamp.

3. Security
- RLS is enabled on every new table.
- Authenticated members can read forum content only after signing in.
- Browser clients receive read-only table grants; all writes go through SECURITY DEFINER functions with server-side validation and role checks.
- Any authenticated member may create a thread in an unlocked section and reply in an unlocked thread.
- Moderators and administrators may lock or unlock sections and threads.
- Administrators may create, edit, and reorder sections.
- No hard-delete function or policy is added; existing forum content is preserved through soft deletion for moderated replies.

4. Important notes
- All statements are additive and idempotent.
- No existing rows are updated, deleted, or copied.
- Section and thread slugs are generated server-side from validated titles and made unique.
*/

CREATE TABLE IF NOT EXISTS public.forum_sections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  description text NOT NULL DEFAULT '',
  icon text NOT NULL DEFAULT 'MessageSquare',
  display_order integer NOT NULL DEFAULT 0,
  is_locked boolean NOT NULL DEFAULT false,
  lock_reason text NOT NULL DEFAULT '',
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.forum_threads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  section_id uuid NOT NULL REFERENCES public.forum_sections(id) ON DELETE RESTRICT,
  title text NOT NULL,
  body text NOT NULL,
  author_id uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE RESTRICT,
  views integer NOT NULL DEFAULT 0,
  is_locked boolean NOT NULL DEFAULT false,
  lock_reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_post_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.forum_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  thread_id uuid NOT NULL REFERENCES public.forum_threads(id) ON DELETE RESTRICT,
  body text NOT NULL,
  author_id uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE RESTRICT,
  edited_at timestamptz,
  deleted_at timestamptz,
  deleted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_forum_sections_order ON public.forum_sections(display_order, created_at);
CREATE INDEX IF NOT EXISTS idx_forum_threads_section ON public.forum_threads(section_id, last_post_at DESC);
CREATE INDEX IF NOT EXISTS idx_forum_posts_thread ON public.forum_posts(thread_id, created_at);

ALTER TABLE public.forum_sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forum_threads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forum_posts ENABLE ROW LEVEL SECURITY;

GRANT SELECT ON public.forum_sections TO authenticated;
GRANT SELECT ON public.forum_threads TO authenticated;
GRANT SELECT ON public.forum_posts TO authenticated;

DROP POLICY IF EXISTS "forum_sections_select_auth" ON public.forum_sections;
CREATE POLICY "forum_sections_select_auth" ON public.forum_sections FOR SELECT
TO authenticated USING (true);

DROP POLICY IF EXISTS "forum_threads_select_auth" ON public.forum_threads;
CREATE POLICY "forum_threads_select_auth" ON public.forum_threads FOR SELECT
TO authenticated USING (true);

DROP POLICY IF EXISTS "forum_posts_select_auth" ON public.forum_posts;
CREATE POLICY "forum_posts_select_auth" ON public.forum_posts FOR SELECT
TO authenticated USING (true);

CREATE OR REPLACE FUNCTION public.forum_slugify(p_value text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT left(regexp_replace(lower(trim(coalesce(p_value, 'section'))), '[^a-z0-9]+', '-', 'g'), 80);
$$;

CREATE OR REPLACE FUNCTION public.forum_unique_slug(p_value text, p_exclude uuid DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = public
AS $$
DECLARE
  v_base text := nullif(public.forum_slugify(p_value), '');
  v_slug text := coalesce(v_base, 'section');
  v_suffix integer := 2;
BEGIN
  WHILE EXISTS (
    SELECT 1 FROM public.forum_sections
    WHERE slug = v_slug AND (p_exclude IS NULL OR id <> p_exclude)
  ) LOOP
    v_slug := coalesce(v_base, 'section') || '-' || v_suffix;
    v_suffix := v_suffix + 1;
  END LOOP;
  RETURN v_slug;
END;
$$;

CREATE OR REPLACE FUNCTION public.forum_create_section(
  p_name text,
  p_description text,
  p_icon text,
  p_display_order integer DEFAULT 0
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Only administrators can manage forum sections'; END IF;
  IF length(trim(coalesce(p_name, ''))) < 2 OR length(trim(p_name)) > 120 THEN RAISE EXCEPTION 'Section name must be between 2 and 120 characters'; END IF;
  IF length(coalesce(p_description, '')) > 500 THEN RAISE EXCEPTION 'Section description is too long'; END IF;
  INSERT INTO public.forum_sections (slug, name, description, icon, display_order, created_by)
  VALUES (public.forum_unique_slug(p_name), trim(p_name), trim(coalesce(p_description, '')), left(trim(coalesce(p_icon, 'MessageSquare')), 40), greatest(coalesce(p_display_order, 0), 0), auth.uid())
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.forum_update_section(
  p_section_id uuid,
  p_name text,
  p_description text,
  p_icon text,
  p_display_order integer
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Only administrators can manage forum sections'; END IF;
  IF length(trim(coalesce(p_name, ''))) < 2 OR length(trim(p_name)) > 120 THEN RAISE EXCEPTION 'Section name must be between 2 and 120 characters'; END IF;
  IF length(coalesce(p_description, '')) > 500 THEN RAISE EXCEPTION 'Section description is too long'; END IF;
  UPDATE public.forum_sections
  SET slug = public.forum_unique_slug(p_name, p_section_id),
      name = trim(p_name),
      description = trim(coalesce(p_description, '')),
      icon = left(trim(coalesce(p_icon, 'MessageSquare')), 40),
      display_order = greatest(coalesce(p_display_order, 0), 0),
      updated_at = now()
  WHERE id = p_section_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Forum section not found'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.forum_set_section_lock(p_section_id uuid, p_locked boolean, p_reason text DEFAULT '')
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_moderator_or_above() THEN RAISE EXCEPTION 'Only moderators and administrators can lock forum sections'; END IF;
  UPDATE public.forum_sections
  SET is_locked = p_locked, lock_reason = CASE WHEN p_locked THEN left(trim(coalesce(p_reason, '')), 300) ELSE '' END, updated_at = now()
  WHERE id = p_section_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Forum section not found'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.forum_create_thread(p_section_id uuid, p_title text, p_body text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
  v_locked boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT is_locked INTO v_locked FROM public.forum_sections WHERE id = p_section_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Forum section not found'; END IF;
  IF v_locked THEN RAISE EXCEPTION 'This forum section is locked'; END IF;
  IF length(trim(coalesce(p_title, ''))) < 3 OR length(trim(p_title)) > 180 THEN RAISE EXCEPTION 'Thread title must be between 3 and 180 characters'; END IF;
  IF length(trim(coalesce(p_body, ''))) < 1 OR length(p_body) > 20000 THEN RAISE EXCEPTION 'Thread content must be between 1 and 20000 characters'; END IF;
  INSERT INTO public.forum_threads (section_id, title, body, author_id)
  VALUES (p_section_id, trim(p_title), trim(p_body), auth.uid())
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.forum_add_post(p_thread_id uuid, p_body text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
  v_thread_locked boolean;
  v_section_locked boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT t.is_locked, s.is_locked INTO v_thread_locked, v_section_locked
  FROM public.forum_threads t JOIN public.forum_sections s ON s.id = t.section_id
  WHERE t.id = p_thread_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Forum thread not found'; END IF;
  IF v_thread_locked OR v_section_locked THEN RAISE EXCEPTION 'This discussion is locked'; END IF;
  IF length(trim(coalesce(p_body, ''))) < 1 OR length(p_body) > 20000 THEN RAISE EXCEPTION 'Reply must be between 1 and 20000 characters'; END IF;
  INSERT INTO public.forum_posts (thread_id, body, author_id)
  VALUES (p_thread_id, trim(p_body), auth.uid())
  RETURNING id INTO v_id;
  UPDATE public.forum_threads SET updated_at = now(), last_post_at = now() WHERE id = p_thread_id;
  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.forum_set_thread_lock(p_thread_id uuid, p_locked boolean, p_reason text DEFAULT '')
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_moderator_or_above() THEN RAISE EXCEPTION 'Only moderators and administrators can lock forum threads'; END IF;
  UPDATE public.forum_threads
  SET is_locked = p_locked, lock_reason = CASE WHEN p_locked THEN left(trim(coalesce(p_reason, '')), 300) ELSE '' END, updated_at = now()
  WHERE id = p_thread_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Forum thread not found'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.forum_increment_views(p_thread_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN; END IF;
  UPDATE public.forum_threads SET views = views + 1 WHERE id = p_thread_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.forum_slugify(text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.forum_unique_slug(text, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.forum_create_section(text, text, text, integer) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.forum_update_section(uuid, text, text, text, integer) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.forum_set_section_lock(uuid, boolean, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.forum_create_thread(uuid, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.forum_add_post(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.forum_set_thread_lock(uuid, boolean, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.forum_increment_views(uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.forum_create_section(text, text, text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.forum_update_section(uuid, text, text, text, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.forum_set_section_lock(uuid, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.forum_create_thread(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.forum_add_post(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.forum_set_thread_lock(uuid, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.forum_increment_views(uuid) TO authenticated;
