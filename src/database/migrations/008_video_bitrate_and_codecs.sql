ALTER TABLE media_variants
  ADD COLUMN IF NOT EXISTS average_bitrate_kbps INTEGER,
  ADD COLUMN IF NOT EXISTS video_codec TEXT,
  ADD COLUMN IF NOT EXISTS audio_codec TEXT;
