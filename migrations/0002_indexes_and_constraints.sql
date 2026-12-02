-- Enforce unique filenames and speed up status + upload_date queries
CREATE UNIQUE INDEX IF NOT EXISTS idx_photos_filename ON photos(filename);
CREATE INDEX IF NOT EXISTS idx_photos_status_upload_date ON photos(status, upload_date DESC);
