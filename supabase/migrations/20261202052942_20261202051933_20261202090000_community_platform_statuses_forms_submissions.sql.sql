/*
# Fix forum_submit_form thread lookup

1. Purpose
- Corrects the thread-lookup statement inside `forum_submit_form` so the thread row and the parent section lock are read with separate, simple SELECT statements instead of one combined SELECT INTO a row variable.
- Behavior and validation are unchanged; this removes a runtime column-count risk in the previous version.

2. Modified functions
- `forum_submit_form(uuid, jsonb)` — same server-side checks (authentication, section/thread lock, published format, required fields, number shape, length limits, generated reference) with a safer lookup.

3. Security
- Unchanged: SECURITY DEFINER, fixed search_path, EXECUTE revoked from PUBLIC/anon, granted to authenticated.

4. Important notes
- Additive/idempotent repair; no tables, columns, or rows are touched.
*/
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
  SELECT * INTO v_thread FROM public.forum_threads
  WHERE id = p_thread_id AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'Community thread not found'; END IF;
  SELECT is_locked INTO v_section_locked FROM public.forum_sections WHERE id = v_thread.section_id;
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

REVOKE EXECUTE ON FUNCTION public.forum_submit_form(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.forum_submit_form(uuid, jsonb) TO authenticated;
