-- "Listening speed" (Settings → Study; shared/study/listeningSpeed.ts, docs/AUDIO.md "Listening speed"): every stored
-- card clip plays on the device at this rate, pitch kept (the clips themselves are never remade).
-- JSON { rate, ramp, ramp_max, ramp_from }; NULL = the default (1×, "Speed up slowly" off).
ALTER TABLE users ADD COLUMN listening_speed TEXT;
