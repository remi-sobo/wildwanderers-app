-- ============================================================
-- Wild Wanderers — Library Phase A2: the movement-clips bucket
-- Spec: specs/WW_Library_Builder_Content_Spec.md (A3, clip storage).
--
-- A PRIVATE bucket for the library's looping clips and their posters. Objects
-- live at {org_id}/{slug}.mp4 and {org_id}/{slug}.jpg, and
-- exercise_library.clip_path / poster_path hold those paths.
--
-- There are deliberately no storage.objects policies for this bucket: no
-- browser role reads or writes it directly. The server (service role) mints
-- short-lived signed upload URLs for staff and signed read URLs for anyone who
-- may read the movement row, always inside the caller's own org folder.
--
-- The older public exercise-media bucket and media_url are left as they are.
-- ============================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('movement-clips', 'movement-clips', false, 26214400, array['video/mp4', 'image/jpeg'])
on conflict (id) do nothing;
