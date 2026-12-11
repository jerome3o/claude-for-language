/**
 * Admin tools: inspect accounts (decks incl. deleted ones, shares, sync state),
 * set a role, toggle can-invite, handle access requests, delete an account.
 *
 * Every tool calls the main API as the signed-in user; the API's
 * adminMiddleware decides (403 for anyone who is not an admin), so nothing
 * here re-checks. Endpoints: worker/src/routes/admin.ts, routes/invites.ts,
 * GET /api/admin/users in worker/src/index.ts.
 */
import { z } from 'zod';
import type { ToolContext } from './context.js';
import { errorResult, guard, jsonResult } from './context.js';

const USER = z
  .string()
  .min(1)
  .describe('The account: a user id or its email address (case-insensitive) — the Chinese app\'s account; "es:<email>" = the same person\'s Spanish-app account.');

const u = (ref: string) => `/api/admin/users/${encodeURIComponent(ref.trim())}`;

interface AdminUserRow {
  id: string;
  email: string | null;
  /** 'zh' = the Chinese app, 'es' = the Spanish app (docs/SPANISH_APP.md). */
  app?: string;
  name: string | null;
  role: string;
  is_admin: boolean;
  can_invite: boolean;
  created_at: string;
  last_login_at: string | null;
  last_opened_at?: string | null;
  install_kind?: string | null;
  deck_count: number;
  note_count: number;
  review_count: number;
}

export function registerAdminTools(ctx: ToolContext): void {
  const { server, api } = ctx;

  server.tool(
    'admin_list_users',
    'ADMIN ONLY (403 otherwise). Every account: id, email, name, role (student | tutor), is_admin, can_invite, created / last login / last opened, install kind (pwa | android | browser) and deck / note / review counts. `query` filters by email or name.',
    { query: z.string().optional().describe('Case-insensitive substring of the email or name.') },
    async ({ query }) =>
      guard(async () => {
        const users = await api.get<AdminUserRow[]>('/api/admin/users');
        const q = query?.trim().toLowerCase();
        const rows = q ? users.filter((x) => `${x.email ?? ''} ${x.name ?? ''}`.toLowerCase().includes(q)) : users;
        return jsonResult({ count: rows.length, users: rows });
      })
  );

  server.tool(
    'admin_get_user',
    'ADMIN ONLY. Debug one account: profile (role, admin, can_invite, landing page, daily budget), counts (decks, notes, reviews + last review, readers, lessons, deleted decks / notes), sync state (install kind, cached audio clips, last opened, last review-event sync, active sessions, MCP tokens), relationships from THIS user\'s side (`my_role` tutor | student, the other person), recent feature requests (with screenshot paths), and `decks` — the same as admin_inspect_user_decks.',
    { user: USER },
    async ({ user }) => guard(async () => jsonResult(await api.get(`${u(user)}/inspect`)))
  );

  server.tool(
    'admin_inspect_user_decks',
    'ADMIN ONLY. A user\'s decks for debugging sync / "I deleted it and it is still there": live decks (note counts, queue priority, created / updated), `deleted_decks` (tombstones in deleted_items with when, plus a name hint from a surviving student copy), `shares_sent` / `shares_received` (tutor → student deck copies with whether each side still exists) and `untombstoned_deleted_sources` (decks the user deleted BEFORE tombstones existed — 23 Sep 2026 — which old devices only drop through the live_deck_ids reconcile in /api/sync/changes).',
    { user: USER },
    async ({ user }) => guard(async () => jsonResult(await api.get(`${u(user)}/decks`)))
  );

  server.tool(
    'admin_set_role',
    'ADMIN ONLY. Set an account\'s role. `tutor` gives the tutor-first app: Students · Decks · Library · More tabs, opens on Students, no study nagging (streaks, "Study today\'s cards", student onboarding), and "Try it" previews of decks and lessons that record nothing. `student` is the default learner app.',
    { user: USER, role: z.enum(['student', 'tutor']) },
    async ({ user, role }) => guard(async () => jsonResult(await api.put(`${u(user)}/role`, { role })))
  );

  server.tool(
    'admin_set_can_invite',
    'ADMIN ONLY. Allow or stop an account creating invite links for new people (admins always can).',
    { user: USER, can_invite: z.boolean() },
    async ({ user, can_invite }) =>
      guard(async () => {
        const target = await api.get<{ user: { id: string } }>(`${u(user)}/inspect`);
        return jsonResult(await api.put(`/api/admin/users/${encodeURIComponent(target.user.id)}/can-invite`, { can_invite }));
      })
  );

  server.tool(
    'admin_set_user_voice_gender',
    'ADMIN ONLY. Set the voice an account\'s chat messages are read aloud in: `male` → the listener\'s male conversation voice, `female` → their female voice, `other` or null → the app\'s usual voice (the same choice the person makes in Profile → "Your voice when your messages are read aloud").',
    { user: USER, voice_gender: z.enum(['male', 'female', 'other']).nullable() },
    async ({ user, voice_gender }) => guard(async () => jsonResult(await api.put(`${u(user)}/voice-gender`, { voice_gender })))
  );

  server.tool(
    'admin_card_state',
    'ADMIN ONLY. Does the server\'s cached card state (what its "due today", tutor stats and get_due_cards read) equal the replay of the account\'s review events? `check` (default, read-only): the repair version / last run, and a dry run over every card — how many cached rows differ, by transition (e.g. "review → new"), how many have no review event at all, a few samples. `repair`: replay every card now and rewrite only the rows that differ (cache columns only, never events). Each account is also repaired by itself on its first queue read and re-checked daily.',
    { user: USER, action: z.enum(['check', 'repair']).optional() },
    async ({ user, action }) =>
      guard(async () =>
        jsonResult(action === 'repair' ? await api.post(`${u(user)}/card-state/repair`, {}) : await api.get(`${u(user)}/card-state`))
      )
  );

  server.tool(
    'admin_preview_delete_user',
    'ADMIN ONLY. What deleting this account would remove (decks, notes, cards, review events, recordings, readers, lessons, relationships, conversations, messages, calls, sessions…), what stays (the user\'s deck / reader copies already in students\' accounts, lessons assigned to others) and how many R2 objects only this user uses. `blockers` lists why it cannot be deleted (own account, admin, ADMIN_EMAIL, system user). Always show this to the human before admin_delete_user.',
    { user: USER },
    async ({ user }) => guard(async () => jsonResult(await api.get(`${u(user)}/deletion-preview`)))
  );

  server.tool(
    'admin_delete_user',
    'ADMIN ONLY. PERMANENTLY delete an account and everything it owns — cannot be undone. Students\' copies of this user\'s decks / readers / lessons are kept. Call admin_preview_delete_user first, show the human what will go, and only proceed when they explicitly ask. `confirm_email` must be the account\'s email, typed exactly (case-insensitive).',
    { user: USER, confirm_email: z.string().min(3).describe('The account\'s email address, as confirmation.') },
    async ({ user, confirm_email }) =>
      guard(async () => {
        if (!confirm_email.includes('@')) return errorResult('confirm_email must be the account\'s email address.');
        return jsonResult(await api.delete(u(user), { confirm_email }));
      })
  );

  server.tool(
    'admin_list_access_requests',
    'ADMIN ONLY. People who tried to sign in without an invite (email, name, attempts, first / last seen, status). Default pending. `suspected_spam` (e.g. "generated_address") marks a likely bot sign-up: listed, never pinged — never approve or dismiss one unless the admin asks.',
    { status: z.enum(['pending', 'approved', 'dismissed', 'all']).optional() },
    async ({ status }) =>
      guard(async () => jsonResult(await api.get('/api/admin/access-requests', { status: status ?? 'pending' })))
  );

  server.tool(
    'admin_handle_access_request',
    'ADMIN ONLY. `approve` creates an email-bound invite so the person gets in the next time they sign in with Google; `dismiss` hides the request.',
    { request_id: z.string().min(1), action: z.enum(['approve', 'dismiss']) },
    async ({ request_id, action }) =>
      guard(async () => jsonResult(await api.post(`/api/admin/access-requests/${encodeURIComponent(request_id)}/${action}`)))
  );

  // ---------- The Spanish app (docs/SPANISH_APP.md) ----------

  server.tool(
    'admin_create_es_invite',
    'ADMIN ONLY. Invite someone to the SPANISH app (the separate Android app for Chinese speakers learning Spanish). Creates an invite bound to `email`: the next time that Google account signs in from the Spanish app, a Spanish-app account is made (separate from any Chinese-app account of the same e-mail). Nothing is sent — tell the person to install the Spanish app and sign in with that Google account. One use; expires in `expires_in_days` (default 30).',
    {
      email: z.string().email().describe('The Google account (e-mail) the invite admits.'),
      expires_in_days: z.number().int().min(1).max(365).optional(),
      note: z.string().max(200).optional().describe('A private note on the invite (who it is for).'),
    },
    async ({ email, expires_in_days, note }) =>
      guard(async () => jsonResult(await api.post('/api/invites', { email, app: 'es', ...(expires_in_days ? { expires_in_days } : {}), ...(note ? { note } : {}) })))
  );

  server.tool(
    'admin_es_voice_samples',
    'ADMIN ONLY. The Spanish app\'s voices (Castilian Spanish, es-ES): the same Spain-life sentence read by each voice, as public MP3 links to play or pass on so the learner can choose. Made once (Azure) and kept. Returns { text, samples: [{ voice, label, gender, url, error? }] }.',
    {},
    async () => guard(async () => jsonResult(await api.get('/api/es/voices/samples')))
  );

  // ---------- Audio backfill (docs/AUDIO.md; worker/src/routes/audio-backfill.ts) ----------

  server.tool(
    'audio_backfill_status',
    'ADMIN ONLY. Read-only state of the TTS audio pipeline. `providers`: per TTS provider (minimax, azure, google) whether it is configured (missing secret names), enabled, available, its account problem, learned RPM / cap, last success, last error and last-hour counts; `stored_clips`: the effective stored-clip order, the first provider, whether it is unavailable, which providers\' clips count as current (audio_settings_get / audio_settings_update change these). `account_problem`: null when MiniMax answers normally, else { code (e.g. 2053 insufficient credit, 1004 / 2049 bad key), message, since, paused_until, errors_in_a_row, probing } — every MiniMax call is paused (5 → 60 min, a probe call after each pause) and no clip loses attempts; `clips_waiting_on_account_errors`; `account` (MiniMax has no balance API for pay-as-you-go keys, so balance is null). Then: current settings (MiniMax model, voice, speed), the backlog of stored clips by kind (word / card sentence / sentence set) and state (current, missing, Google-made, old voice/model, waiting to retry), clips by provider / model / voice, recent failures, the MiniMax rate limiter (the LEARNED RPM — adaptive, starts at 8/min, ×1.25 (≥ +2) per clean busy minute, halves on a 1002 — with its cap, last_rate_limited_at and recent changes; night mode, tokens, last-hour calls by priority, rate-limited count, whether the backfill pump is running), measured throughput (clips/min), an ETA for the whole backlog, and eta_at_learned_rpm (the ETA at the batch share of the learned rate). `upgrade_window` (null unless upgrade_backup_clips is on with upgrade_backup_window_days set): { days, providers (the backups), clips (backup clips of notes due within the window — what the backfill remakes with the first provider), kept_backup_clips (the rest, kept), by_kind, eta_minutes, summary e.g. "upgrade window: 5 days → 3,120 clips to remake with MiniMax…" }. `upgrade_window_preview_days: N` adds `upgrade_window_preview`: the same numbers for a window of N days whatever the settings are now (read-only: nothing changes).',
    {
      upgrade_window_preview_days: z
        .number()
        .int()
        .min(1)
        .max(60)
        .optional()
        .describe('Also count what an upgrade window of this many days would remake (cost scope before turning it on). Read-only.'),
    },
    async ({ upgrade_window_preview_days }) =>
      guard(async () =>
        jsonResult(
          await api.get(
            '/api/admin/audio/backfill',
            upgrade_window_preview_days ? { upgrade_window_preview_days: String(upgrade_window_preview_days) } : undefined,
          ),
        ),
      )
  );

  server.tool(
    'audio_backfill_run',
    'ADMIN ONLY. Kick the audio backfill: starts the pump (a no-op when one is running). With `limit`, also queues the next `limit` clips of the backlog (priority order, ≤ 500) right away. Everything still goes through the shared MiniMax rate limiter.',
    { limit: z.number().int().min(0).max(500).optional().describe('Also queue this many backlog clips now (default 0 = just the pump).') },
    async ({ limit }) => guard(async () => jsonResult(await api.post('/api/admin/audio/backfill/run', limit ? { limit } : {})))
  );

  server.tool(
    'audio_retry_failed',
    'ADMIN ONLY. Retry clips that are waiting out a failure, now: their attempts go back to 0 and the backfill picks them on its next pass. No `error_code` = clips that failed because of the MiniMax ACCOUNT (2053 insufficient credit, 1008, 1004 / 2049 bad key, HTTP 401 / 403); a code (e.g. 2053, or an HTTP status) = only those; "all" = every failure. Also ends a running account pause so the next call probes MiniMax at once, and starts the pump. Use after fixing the MiniMax account.',
    { error_code: z.union([z.number().int(), z.string().max(12)]).optional().describe('A MiniMax base_resp code (2053), an HTTP status (401), or "all". Default: every account-level error.') },
    async ({ error_code }) => guard(async () => jsonResult(await api.post('/api/admin/audio/retry-failed', error_code !== undefined ? { error_code } : {})))
  );

  server.tool(
    'audio_lessons_rerender',
    'ADMIN ONLY. Re-render every READY audio lesson still in an old layout in its current one: "story" lessons (each chunk ×3 then its English → ×3, the English, ×2 more; Oct 2026) and "sleep" lessons (each example sentence ×3 then its English → ×3, the English, ×2 more; Nov 2026). The clips are cut out of each lesson\'s own MP3 — nothing is translated or spoken again; ids, titles, companion mini lessons and listens stay; the file gets a new version (the podcast feed and the apps fetch it again). `format` "story" | "sleep" | "all" (default all). `dry_run` (default TRUE) only lists the lessons with their length now and about how long after; `dry_run: false` queues one job per lesson. Safe to repeat. The deploy that brought each layout already queued this once (`once` per format in the reply). Dialogue lessons are never touched.',
    {
      format: z.enum(['story', 'sleep', 'all']).optional().describe('Which lessons (default "all").'),
      dry_run: z.boolean().optional().describe('Default true: list only. false = queue the re-renders.'),
    },
    async ({ format, dry_run }) => guard(async () => jsonResult(await api.post('/api/admin/audio-lessons/rerender', { format: format ?? 'all', dry_run: dry_run !== false })))
  );

  // ---------- Audio providers (docs/AUDIO.md "Providers"; worker/src/routes/audio-settings.ts) ----------

  const PROVIDER = z.enum(['minimax', 'azure', 'google']);
  const ORDER = z.array(PROVIDER).min(1).max(3);

  server.tool(
    'audio_settings_get',
    'ADMIN ONLY. Read-only. Which TTS provider speaks and in what order: `settings` = { stored_order (providers tried for clips that are KEPT: word / card sentence / sentence-set clips, lesson + chat clips cached on devices), live_order (played once: chat Read-aloud fallback, role-play replies), upgrade_backup_clips (remake a backup provider\'s clips with the first provider once it is available again), upgrade_backup_window_days (1–60 or null: with upgrade on, only the backup clips of notes that come up within N days are remade — cards due by the end of the owner\'s study day + N days, ⚡ bumped, Up next, open one-off homework; null = every backup clip), providers: { minimax | azure | google: { enabled, max_rpm, voices: { default, female, male }, speed_factor (card clips: rate = 1 + (app speed − 1) × factor), conversation_rate (the provider\'s own rate for conversation exercises, default until a learner picks one) } }, voice_pool: [{ id, speed_factor }] (the MiniMax voices new sentence clips are spread over; the house voice always in) }; `voice_pool` = { catalogue (the curated Mandarin voices), effective (the pool as it runs: house voice first, each voice\'s speed + settings hash), sample_text }; `defaults` (MiniMax only for stored, Google live fallback); `catalogue` (curated voices per provider); `providers` (configured? missing secrets, account problem, learned RPM, last success / error); `effective` (the orders minus disabled / unconfigured providers, which providers\' clips are current, the rates cards (0.6) and conversations are spoken at). `azure_voices: true` also lists the zh-CN voices Azure offers in its region (proves the key works).',
    { azure_voices: z.boolean().optional().describe('Also list the zh-CN voices of the configured Azure region (one read-only Azure call).') },
    async ({ azure_voices }) => guard(async () => jsonResult(await api.get('/api/admin/audio/settings', azure_voices ? { azure_voices: '1' } : undefined)))
  );

  server.tool(
    'audio_settings_update',
    'ADMIN ONLY. Change the TTS provider settings (only the fields given; validated — a 400 lists every problem). Typical: MiniMax out of credit → stored_order ["minimax", "azure"] (Azure makes clips while MiniMax is paused; with upgrade_backup_clips the backfill remakes them with MiniMax later). Reordering so another provider is first makes the backfill remake every clip with it (unless upgrade_backup_clips is false). upgrade_backup_window_days limits the upgrade to notes that come up within N days (null = no limit); audio_backfill_status `upgrade_window_preview_days` shows what a window would cost first. `reset: true` = back to the defaults. Takes effect within ~30 s. Returns the same view as audio_settings_get.',
    {
      stored_order: ORDER.optional().describe('Providers for clips that are kept, first = preferred. Disabled / unconfigured ones are skipped at run time.'),
      live_order: ORDER.optional().describe('Providers for live playback nobody keeps.'),
      upgrade_backup_clips: z.boolean().optional(),
      upgrade_backup_window_days: z
        .number()
        .int()
        .min(1)
        .max(60)
        .nullable()
        .optional()
        .describe('With upgrade_backup_clips: remake only the backup clips of notes due within this many days (1–60); null = no limit.'),
      // partialRecord: zod 4's record over an enum requires every key.
      providers: z
        .partialRecord(
          PROVIDER,
          z.object({
            enabled: z.boolean().optional(),
            max_rpm: z.number().int().min(1).max(600).optional().describe('Hard cap on requests per minute (Azure F0 allows 20 / 60 s).'),
            voices: z.object({ default: z.string().optional(), female: z.string().optional(), male: z.string().optional() }).optional(),
            speed_factor: z.number().min(0).max(2).optional().describe('Card clips: rate = 1 + (card speed − 1) × factor (Azure 0.75: 0.8 → 0.85, 0.6 → 0.7).'),
            conversation_rate: z.number().min(0.25).max(2).optional().describe("The provider's own rate for conversation exercises when the learner hasn't picked one (1 = natural; sounds natural ~0.6–1.2; defaults MiniMax 0.85, Azure 0.75, Google 0.8)."),
          }),
        )
        .optional(),
      card_speed: z
        .number()
        .min(0.5)
        .max(1)
        .optional()
        .describe('The speed NEW stored clips (words, card sentences, example sentences) are made at, MiniMax\'s scale (1 = natural; default 0.8 since Dec 2026, 0.6 before). Clips made at an accepted_card_speeds speed stay current — changing it never remakes a clip; the devices play every clip at the learner\'s listening speed.'),
      accepted_card_speeds: z
        .array(z.number().min(0.5).max(2))
        .max(4)
        .optional()
        .describe('Older card speeds whose clips stay current (default [0.6]). Taking a speed OUT makes every clip made at it old voice — the backfill would remake them all (~165k for 0.6): never without Jerome asking.'),
      voice_pool: z
        .array(
          z.union([
            z.string(),
            z.object({
              id: z.string(),
              speed_factor: z.number().min(0.8).max(1.2).optional().describe('Card speed × this for this voice (1 = the card speed; evens out a voice that speaks noticeably faster or slower).'),
            }),
          ]),
        )
        .max(12)
        .optional()
        .describe(
          'The voice pool: MiniMax voices new stored SENTENCE clips (sentence sets, card sentence clues) are spread over, one per sentence (deterministic, male / female balanced); word clips keep the house voice. Only the curated Mandarin voices (`voice_pool.catalogue` in audio_settings_get; audio_minimax_voices lists MiniMax\'s own) are accepted; the house voice (providers.minimax.voices.default) is always in. Replaces the whole list. Adding a voice never remakes an existing clip; removing one makes its clips old voice (remade by the backfill). Jerome picks these by ear on /admin/audio — do not change it unless he asks.',
        ),
      reset: z.boolean().optional().describe('true = every setting back to the defaults (the other fields are ignored).'),
    },
    async ({ reset, ...rest }) =>
      guard(async () => {
        if (reset) return jsonResult(await api.put('/api/admin/audio/settings', { reset: true }));
        const body = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined));
        if (Object.keys(body).length === 0) return errorResult('Nothing to change: pass stored_order, live_order, upgrade_backup_clips, upgrade_backup_window_days, providers, voice_pool, card_speed, accepted_card_speeds or reset.');
        return jsonResult(await api.put('/api/admin/audio/settings', body));
      })
  );

  server.tool(
    'audio_minimax_voices',
    'ADMIN ONLY. Read-only, no TTS cost: MiniMax\'s own "Chinese (Mandarin)_" system voices, live from its Get Voice API, each with MiniMax\'s description and `curated` (offered for the voice pool), `in_pool`, `excluded` (why the curation rule keeps it out: Cantonese, a dialect / regional accent, a child / teen / "girl", elderly, cute / sweet / soft / whispering, or a character voice; null = allowed). `missing_from_minimax` = curated ids MiniMax no longer lists. docs/AUDIO.md "Voice pool".',
    {},
    async () => guard(async () => jsonResult(await api.get('/api/admin/audio/minimax-voices')))
  );

  server.tool(
    'audio_tts_compare',
    'ADMIN ONLY. Calibration (4 MiniMax calls): the same sentence in the house voice with the old model (speech-02-hd) and the current one, at the house speed and at 1.0, with each clip\'s duration — to check the current model speaks at the same perceived speed.',
    { text: z.string().max(200).optional().describe('A Chinese sentence (default: a 16-character everyday sentence).') },
    async ({ text }) => guard(async () => jsonResult(await api.post('/api/admin/audio/compare', text ? { text } : {})))
  );
}
