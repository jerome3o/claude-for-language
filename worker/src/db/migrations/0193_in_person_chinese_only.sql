-- 🤝🇨🇳 In-person games: Chinese only (docs/IN_PERSON_GAMES.md "🇨🇳 Chinese only & 🎲 game feedback in person"). The host's
-- setup switch (ON by default): the game's session carries `chinese_only`, the host's phone listens for English (one mic in
-- a room — the stricter ENGLISH_RULE_IN_PERSON) and English costs a round a star, as in a call.
ALTER TABLE in_person_games ADD COLUMN chinese_only INTEGER NOT NULL DEFAULT 0;
