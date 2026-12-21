-- 🖼 Pictures and link cards on board pages (shared/calls/boardItems.ts, docs/VIDEO_CALLS.md
-- "Pictures and link cards on the board").
--
-- A page's items (pictures: an R2 key + position + size; link cards: the URL and the preview the
-- call room fetched once) as JSON, written back with the page by the CallRoom Durable Object.
ALTER TABLE board_pages ADD COLUMN items_json TEXT;

-- Every picture uploaded to a board (R2 `board-images/<scope>/<id>.<ext>`, private). The row is
-- what the media route checks: only the two people of the relationship (or, for a solo call's
-- board, its owner) may read it.
CREATE TABLE IF NOT EXISTS board_images (
  key TEXT PRIMARY KEY,
  relationship_id TEXT,
  -- The board's owner for a solo call; for a relationship, the uploader.
  owner_id TEXT NOT NULL,
  uploaded_by TEXT NOT NULL,
  call_id TEXT,
  content_type TEXT NOT NULL,
  bytes INTEGER NOT NULL,
  width INTEGER,
  height INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_board_images_relationship ON board_images(relationship_id);
CREATE INDEX IF NOT EXISTS idx_board_images_owner ON board_images(owner_id);
CREATE INDEX IF NOT EXISTS idx_board_images_call ON board_images(call_id);
