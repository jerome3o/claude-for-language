-- The Spanish app (docs/SPANISH_APP.md "Notes"): an English gloss on a Spanish note, shown small
-- under the Chinese meaning on the card back. Written by the content service for es accounts only
-- (services/content/es-notes.ts; POST /api/es/notes, POST /api/es/notes/batch, the MCP es_add_cards).
-- NULL on every existing note and on every Chinese-app note. Plain ADD COLUMN: safe on production D1.
ALTER TABLE notes ADD COLUMN english_gloss TEXT;
