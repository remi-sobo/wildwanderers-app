-- ============================================================
-- Wild Wanderers — Player music: MP3 in the clips bucket
--
-- The workout player can play an org's own music under a workout. The tracks
-- sit beside the outdoor welcome and send-off in the private movement-clips
-- bucket, at fixed names in the org's folder (_music-1.mp3 and so on), and
-- are read through the same short-lived signed links. This only lets the
-- bucket accept MP3; the 25MB limit and the lack of any browser-facing
-- storage policy are unchanged.
-- ============================================================
update storage.buckets
set allowed_mime_types = array['video/mp4', 'image/jpeg', 'audio/mpeg']
where id = 'movement-clips';
