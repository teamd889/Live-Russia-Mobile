/*
# Forum reply moderation actions (additive)

Adds two SECURITY DEFINER actions that the browser cannot perform directly
because forum_posts is read-only to clients:

- forum_edit_post(post_id, body): the author may edit their own reply while it
  has not been removed; sets edited_at.
- forum_delete_post(post_id): the author or a moderator/administrator may
  remove a reply; soft delete (deleted_at / deleted_by) so no content is lost.
*/

CREATE OR REPLACE FUNCTION public.forum_edit_post(p_post_id uuid, p_body text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  IF length(trim(coalesce(p_body, ''))) < 1 OR length(p_body) > 20000 THEN RAISE EXCEPTION 'Reply must be between 1 and 20000 characters'; END IF;
  UPDATE public.forum_posts
  SET body = trim(p_body), edited_at = now()
  WHERE id = p_post_id AND author_id = auth.uid() AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Reply not found or not yours to edit'; END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.forum_delete_post(p_post_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_author uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
  SELECT author_id INTO v_author FROM public.forum_posts WHERE id = p_post_id AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Reply not found'; END IF;
  IF v_author <> auth.uid() AND NOT public.is_moderator_or_above() THEN
    RAISE EXCEPTION 'Only the author or a moderator can remove this reply';
  END IF;
  UPDATE public.forum_posts
  SET deleted_at = now(), deleted_by = auth.uid()
  WHERE id = p_post_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.forum_edit_post(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.forum_delete_post(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.forum_edit_post(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.forum_delete_post(uuid) TO authenticated;
