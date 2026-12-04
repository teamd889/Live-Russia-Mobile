/*
# Seed the nine Community Platform homepage sections

1. Purpose
- Creates the nine community sections the owner specified for the redesigned homepage: Community Announcements, Community Rules, Community News, Loan Center, Support Center, Complaints (plus the non-thread destinations Community Radio, Voice Rooms and Staff Directory, which are links to real pages, not rows).
- This is structure only: NO threads, posts, applications, or any member content are created. The owner builds and manages all real threads himself.
- Community Radio, Voice Rooms and Staff Directory remain real pages (radio tables, WebRTC rooms, departments/staff assignments) and are deliberately NOT seeded here.

2. Modified tables
- `forum_sections` — six rows inserted with stable slugs, only if the slug does not already exist (idempotent; re-runs and rebuilt databases never duplicate).

3. Security
- No policy, grant, or function changes. Sections remain admin-managed through the existing SECURITY DEFINER functions.

4. Important notes
- Additive only; no existing row is updated or removed.
- `created_by` is left null for seeded sections; administrators can rename or reorder them in the Section Manager at any time.
*/
INSERT INTO public.forum_sections (slug, name, description, icon, display_order) VALUES
  ('community-announcements', 'Community Announcements', 'Official announcements and notices from the project team', 'Sparkles', 1),
  ('community-rules', 'Community Rules', 'The rules every member of the community follows', 'ScrollText', 2),
  ('community-news', 'Community News', 'News and updates from across LIVE RUSSIA GAMING', 'FileText', 3),
  ('loan-center', 'Loan Center', 'Management rules, loan requests and loan offers', 'HandCoins', 4),
  ('support-center', 'Support Center', 'Application formats, support requests and member help', 'LifeBuoy', 5),
  ('complaints', 'Complaints', 'Member complaints and administrator complaints', 'Gavel', 6)
ON CONFLICT (slug) DO NOTHING;
