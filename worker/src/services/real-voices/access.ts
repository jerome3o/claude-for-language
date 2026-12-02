/**
 * 🎧 Real voices: who may hear a SHARED source (docs/REAL_VOICES.md "Adding a source"). One SQL
 * clause per kind, over `src` (a real_audio_sources alias) and `uid` (the bound user id). A source
 * only its owner hears needs nothing here — it sets `owner_id` when it is indexed.
 */
export const SHARED_ACCESS: Record<string, (src: string, uid: string) => string> = {
  // A podcast episode on my list.
  podcast: (src, uid) => `EXISTS (SELECT 1 FROM podcast_episode_users pu WHERE pu.user_id = ${uid} AND pu.episode_id = ${src}.source_id)`,
  // A Watch video on my list.
  video: (src, uid) => `EXISTS (SELECT 1 FROM watch_video_users wu WHERE wu.user_id = ${uid} AND wu.video_id = ${src}.source_id)`,
};

/** When I added a shared source (for "newest first"); owned sources use their own created_at. */
export const SHARED_ADDED_AT: Record<string, (src: string, uid: string) => string> = {
  podcast: (src, uid) => `(SELECT pu.created_at FROM podcast_episode_users pu WHERE pu.user_id = ${uid} AND pu.episode_id = ${src}.source_id)`,
  video: (src, uid) => `(SELECT wu.created_at FROM watch_video_users wu WHERE wu.user_id = ${uid} AND wu.video_id = ${src}.source_id)`,
};
