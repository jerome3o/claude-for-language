# Running your own copy of the app (a fork)

This is the playbook for **an agent helping someone run their own, separate copy of this app** from
a GitHub fork. Typically that someone is a tutor who is not a developer. Their copy has its own
Cloudflare account, Google sign-in, keys, web address and users, and shares nothing with the
original. The original lives at `jerome3o/claude-for-language`; "upstream" below means that repo.

If you are that agent, read this whole file before you start, then work through it **with** the
person, one step at a time.

## 0. How to work with the person

- **Use the language they write in.** If they write in Chinese, explain everything in Chinese.
  Keep code, file names and the exact names of settings and keys as they are.
- **Plain words, one step at a time.** Say what you are about to do and why, then do it. After each
  step, say what is done and what comes next. Never paste a wall of instructions.
- **You run everything.** They have no development environment. You work in the cloud container:
  you edit the fork, run checks, push and watch the deploy. Never ask them to run commands.
- **Secrets never go in the chat.** API keys, client secrets and tokens are typed or pasted by
  them straight into the service that stores them:
  - **GitHub Actions secrets** (repo → Settings → Secrets and variables → Actions) for everything
    in section 5;
  - this Claude Code environment's credential form (the `request_credential` tool, where
    available) for a token you must use yourself, e.g. the Cloudflare API token in section 3.

  If they paste a key into the chat by mistake, tell them to revoke it and make a new one.
- **Claude in Chrome can do the clicking.** Sign-ups and dashboards (Cloudflare, Google Cloud,
  Anthropic Console, MiniMax, SendGrid…) are web forms. If they have the Claude in Chrome
  extension, you can write them a short prompt to give it for each step. Tell them to type
  passwords, payment details and verification codes themselves, and to copy each key straight into
  GitHub secrets.
- **CLAUDE.md is written for the original app's owner (Jerome).** Its architecture rules and test
  commands apply here too. Its personal preferences (who Jerome is, "every session ends in a merged
  PR", the Lab app parity rule, the feature-request MCP workflow) do NOT. In the fork, the person
  you are helping decides. Ask them how they want changes landed: straight to `main` is fine for a
  one-person fork.
- **Never push to upstream** or open pull requests against it.

## 1. Get the fork up to date

Their fork may be very old: upstream changes many times a day.

1. Check how far behind it is. Add upstream as a remote (`git remote add upstream
   https://github.com/jerome3o/claude-for-language`), fetch it, and compare (`git rev-list --count
   main..upstream/main`, and the other way round for their own commits).
2. **If the fork has no commits of their own** (the usual case), make its `main` exactly upstream's
   `main`. You can do this with GitHub's **Sync fork** button, or with `git reset --hard
   upstream/main` and a force-push. Explain what a force-push does and ask first.
3. **If they have their own commits**, show them the list and ask whether any are worth keeping.
   Merge upstream in rather than rewriting history when they want to keep them.

**Disable the workflows they don't need.** In GitHub's Actions tab, use "Disable workflow"; that
is not a code change, so it never conflicts with upstream later. Disable:
- android-build, android-lab-build, android-es-build (the Android apps);
- desktop-build;
- jev-experiment;
- e2e-tests, unless you want the nightly run.

Keep **Deploy** (`deploy.yml`) and **PR Checks**.

## 2. Help them choose features

Do this as a short conversation before any sign-up. Explain the choices in their language, say
what each costs, and recommend a starting set. Features without their key still appear in the
menus but answer "not set up". Hiding a feature completely is a code change (see section 9).

| Feature | What it is | Needs | Recommend |
|---|---|---|---|
| **The core app** | Flashcards with spaced repetition, offline study, decks, homework, chats with students, the tutor dashboard, progress | Cloudflare + Google sign-in | Always |
| **Video calls + call games** | Calls with students in the app, the whiteboard, in-call games (Let's meet, Book by phone, Directions…), 🤝 games in person, guest call links for people without an account | Nothing extra to start. A **Cloudflare TURN key** (free tier) makes calls connect on strict networks (offices, some mobile networks); without it, some calls will fail to connect. | Yes, with TURN |
| **Claude AI features** | Make decks and cards from a word list, Ask Claude on a card, write readers and mini lessons, session notes after a call, card checks | **Anthropic API key**. This is pay-as-you-go and separate from a Claude.ai Max plan. | Yes |
| **Card audio** | Native-sounding audio for every card and sentence | **MiniMax API key** (the minimum for automatic card audio). Optional extras: Google TTS key, Azure Speech key. | Yes |
| **Pictures and photos** | Pictures on cards and readers, picture hunts, reading words from a photo (＋ Add tab), 📺 Watch transcripts | **Gemini API key** (Google AI Studio) | Optional |
| **Good transcription** | Call transcripts, live captions, podcasts, "My audio" | **Soniox API key**. Without it, call transcripts fall back to Gemini, then to Cloudflare's built-in Whisper. | Optional |
| **E-mail** | Sign-in by e-mailed code (**the way in for students in mainland China, where Google is blocked**), homework e-mails, chat e-mail alerts, the weekly health report | **SendGrid API key** plus a verified sender address | Yes, if any students are in China |
| **Pronunciation scoring** | Scores for students' recordings ("Needs your ear") | **Azure Speech key + region** | Optional |
| **Claude.ai connector (MCP server)** | Lets the tutor manage decks, homework and students by chatting with Claude on claude.ai | Nothing extra beyond the core setup (a KV namespace and one generated secret) | Yes, it suits a tutor with a Claude plan |
| **Push notifications on the web** | Call and chat alerts in the browser | Nothing: a key pair is made automatically | Automatic |

**Leave these out of a fork** (they are tied to the original owner or need app-store work):
- the Android Lab, hybrid Android, Spanish and desktop apps (their students use the web app,
  which installs on a phone home screen);
- `CCR_FEATURE_REQUEST_*`;
- `NTFY_TOPIC` (optional phone pings);
- `TYPESAFE_AI_KEY` (an experiment);
- `FCM_SERVICE_ACCOUNT_JSON`.

**Rough monthly cost** for one tutor and a handful of students. Check the current prices on each
site.
- **Cloudflare Workers Paid:** about US$5/month. Recommended: the free plan's 10 ms CPU limit and
  10,000 queue operations a day are too small for this app.
- **Anthropic:** pay-as-you-go, usually a few dollars a month at this scale. The app's daily
  AI cost cap, `AI_DAILY_COST_CAP_USD` in `worker/wrangler.toml`, defaults to 10 a day. Suggest a
  lower cap such as 3.
- **MiniMax:** pay-as-you-go, small.
- **SendGrid:** check its current plans.
- **Gemini and Soniox:** pay-as-you-go, small.
- **Cloudflare TURN:** free up to a generous monthly amount.

## 3. Sign up for the accounts

Go through only the ones their choices need. For each, tell them where to go, what to click and
**which GitHub secret name to paste the value into** (section 5).

1. **Cloudflare** (dash.cloudflare.com):
   - Make the account and subscribe to **Workers Paid**.
   - Note the **Account ID** (on the account home page) → secret `CLOUDFLARE_ACCOUNT`.
   - Create an **API token** (My Profile → API Tokens → Create Token → Custom token) with account
     permissions: Workers Scripts Edit, D1 Edit, Workers R2 Storage Edit, Workers KV Storage Edit,
     Queues Edit, Cloudflare Pages Edit, Account Settings Read. Paste it into secret
     `CLOUDFLARE_TOKEN`.
     - If they will use their own domain, also give the token Zone → Workers Routes Edit and DNS
       Edit for that zone.
   - If you need to run `wrangler` yourself in section 4, ask for the same token through
     `request_credential` for host `api.cloudflare.com`, not in the chat. Then run wrangler with a
     dummy `CLOUDFLARE_API_TOKEN`; the proxy swaps in the real one. You may first have to allow
     `api.cloudflare.com` in this environment's network settings.
   - For video calls: Realtime → TURN → create a TURN key. Its **Turn Token ID** goes to
     `TURN_KEY_ID` and its **API token** to `TURN_KEY_API_TOKEN`.

2. **Google Cloud** (console.cloud.google.com), for "Sign in with Google":
   - Create a project.
   - Set up the **OAuth consent screen**: External, app name, support e-mail, scopes `email`,
     `profile`, `openid`.
   - **Publish** the app (basic scopes need no Google review); otherwise only listed test users can
     sign in.
   - Create an **OAuth client ID** of type **Web application**.
   - Authorised redirect URIs. Add these once you know the addresses from section 4; you can come
     back and add them later:
     - `https://<api worker>.<their subdomain>.workers.dev/api/auth/callback`
     - `https://<mcp worker>.<their subdomain>.workers.dev/callback`, if they use the MCP server
     - `http://localhost:8787/api/auth/callback`, optional, for local development
   - Client ID → `GOOGLE_CLIENT_ID`; client secret → `GOOGLE_CLIENT_SECRET`.

3. **Anthropic** (console.anthropic.com): add billing, set a monthly spend limit, and create an API
   key → `ANTHROPIC_API_KEY`. Explain that this is separate from their Claude.ai plan.

4. **MiniMax** (the international platform, minimax.io): add credit and create an API key →
   `MINIMAX_API_KEY`. If their plan allows fewer than 55 requests a minute, lower `MINIMAX_RPM` and
   `MINIMAX_RPM_MAX` in `worker/wrangler.toml`.

5. **Optional keys** (Gemini, Soniox, Azure, Google TTS):
   - **Gemini** (aistudio.google.com) → `GEMINI_API_KEY`.
   - **Soniox** (soniox.com) → `SONIOX_API_KEY`.
   - **Azure Speech** (portal.azure.com, a Speech resource) → `AZURE_SPEECH_KEY` and
     `AZURE_SPEECH_REGION`.
   - **Google TTS** (the Cloud Text-to-Speech API in their Google Cloud project, an API key
     restricted to it) → `GOOGLE_TTS_API_KEY`.

6. **SendGrid** (sendgrid.com):
   - Create an API key with Mail Send → `SENDGRID_API_KEY`.
   - **Verify a sender**: Single Sender, or better, domain authentication.
   - Then set `FROM_EMAIL` / `FROM_NAME` in `worker/src/services/email.ts` to that sender (section 4).

## 4. Create the Cloudflare resources and set the fork's addresses

**Create these once**, with wrangler (token via `request_credential`) or in the Cloudflare
dashboard through Claude in Chrome. Their ids are not secret.

| Resource | Command | Goes into |
|---|---|---|
| D1 database | `wrangler d1 create chinese-learning-db` | `database_id` in **both** `worker/wrangler.toml` and `mcp-server/wrangler.toml` |
| R2 bucket | `wrangler r2 bucket create chinese-learning-audio` | (name already in `worker/wrangler.toml`) |
| KV namespace (MCP) | `wrangler kv namespace create OAUTH_KV` | `id` under `OAUTH_KV` in `mcp-server/wrangler.toml` |
| Pages project | `wrangler pages project create <name> --production-branch main` | `--project-name` in `deploy.yml` |

Notes:
- The Pages project name decides the web address, `<name>.pages.dev`. The name must be free
  worldwide, so pick something like `<her-name>-chinese`.
- Find their **workers.dev subdomain** in Workers & Pages → Overview (they choose it the first
  time). The API will then be `https://chinese-learning-api.<subdomain>.workers.dev` and the MCP
  server `https://chinese-learning-mcp.<subdomain>.workers.dev`.
- Queues and Durable Objects are created by the deploy itself.

**Edit the instance values.** Make all of this ONE commit called "Instance config", so later
merges from upstream are easy to resolve: keep their values, take everything else from upstream.
There is no central config file yet; these are the places, from a full search.

Must change:
- `worker/wrangler.toml`: `database_id`; `FRONTEND_URL` (their web address: every link the app hands out uses it); `WEB_ORIGINS`
  (their web address(es)); `API_ORIGINS` (their API address(es)). Lower `AI_DAILY_COST_CAP_USD`
  if they want.
- `mcp-server/wrangler.toml`:
  - `database_id` and the `OAUTH_KV` id.
  - In `[[migrations]]`, change the v1 entry's `new_classes = ["ChineseLearningMCP"]` to
    `new_sqlite_classes = ["ChineseLearningMCP"]`. New Cloudflare accounts refuse key-value-backed
    Durable Objects, so the first MCP deploy fails otherwise. Make this change only in the fork:
    upstream's account already has the old class.
- `mcp-server/wrangler.toml`: `API_URL` (their API address).
- `frontend/public/_headers` (the CSP): in `connect-src` (https and wss), `media-src` and
  `report-uri`, replace upstream's API hosts with theirs. Without this, the browser blocks every API
  call.
- `.github/workflows/deploy.yml`:
  - `VITE_API_URL` (their API address);
  - `--project-name` (their Pages project);
  - **delete the "Attach custom domains" step**, or change its pairs to their own domain.
- `.github/workflows/pr-checks.yml`: `VITE_API_URL`.
- `worker/src/services/hosts.ts`: the `LEGACY_*` / `CUSTOM_*` constants. Point them at their
  addresses, or at none. `LEGACY_API_ORIGIN` is the Google sign-in fallback, `CUSTOM_API_ORIGIN` the
  host of the unsubscribe links in e-mails (or set `PUBLIC_API_URL`).
- The Android Lab app: build with `WEB_URL=<their web address>` (`android-lab/app/build.gradle.kts`), and set
  its API hosts in `ServerConfig.kt`.
- `worker/src/services/cors-origins.ts`: replace upstream's hosts with theirs.
- `frontend/src/api/apiBase.ts`: `API_BASE_BY_HOST` maps upstream's custom domain. Replace it
  with their custom domain, or leave it if they have none.
- `worker/src/services/email.ts`: `FROM_EMAIL` and `FROM_NAME` (their verified SendGrid sender),
  if they use e-mail.

Nice to change:
- The app name: `frontend/public/manifest.json`, `frontend/index.html`, and `FROM_NAME`.
- `frontend/src/pages/PrivacyPage.tsx`: `CONTACT_EMAIL`.
- The "ask Jerome to turn on invites" text: `frontend/src/pages/ConnectionsPage.tsx`,
  `worker/src/index.ts`.

Leave alone:
- `native/`, `desktop/`, `android-lab/` (unused in a web-only fork).
- The "app has moved" banner (`frontend/src/services/movedSite.ts`); it only shows on upstream's
  old address.

After editing:
1. Run the checks from CLAUDE.md's pre-merge checklist (typecheck, `npm test`, the frontend
   build, `wrangler deploy --dry-run` for worker and mcp-server).
2. Update the tests that pin upstream's hosts (e.g. `frontend/src/api/apiBase.test.ts`) only if
   they fail.

## 5. GitHub Actions secrets

`deploy.yml` pushes the worker's secrets from GitHub **on every deploy**. A secret not set in
GitHub is pushed as empty, which simply turns its feature off. So **never set worker secrets by
hand with `wrangler secret put`**: the next deploy blanks them. Put everything in GitHub (repo →
Settings → Secrets and variables → Actions → New repository secret), using these exact names.

| Secret | Needed for |
|---|---|
| `CLOUDFLARE_TOKEN`, `CLOUDFLARE_ACCOUNT` | Every deploy (required) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Sign-in (required) |
| `SESSION_SECRET` | Required: a long random string (see below) |
| `ADMIN_EMAIL` | Required: the Google (or e-mail-code) address of the owner — the first account, admin |
| `MCP_COOKIE_ENCRYPTION_KEY` | The MCP server: a long random string |
| `ANTHROPIC_API_KEY` | Claude features |
| `MINIMAX_API_KEY` | Card audio |
| `TURN_KEY_ID`, `TURN_KEY_API_TOKEN` | Reliable video calls |
| `SENDGRID_API_KEY` | E-mail sign-in and e-mails |
| `GEMINI_API_KEY`, `SONIOX_API_KEY`, `GOOGLE_TTS_API_KEY`, `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION` | Optional features |

**Random strings:** a password manager's generator works, or have them run `openssl rand -hex 32`
in a terminal. If you generate the value for them, say it is then in this chat, and that it is
only an internal signing key.

Leave the rest unset: `NTFY_TOPIC`, `VAPID_*` (made automatically), `FCM_SERVICE_ACCOUNT_JSON`,
`TYPESAFE_AI_KEY`, `CCR_FEATURE_REQUEST_*`, and the Android and desktop signing secrets.

## 6. Deploy

1. Push the "Instance config" commit to `main`. `deploy.yml` then:
   - type-checks and tests;
   - applies all D1 migrations;
   - creates the queues;
   - deploys the API worker and sets its secrets;
   - deploys the web app to Pages and the MCP server.
2. Watch the run with `gh api` (or the Actions tab) and fix what fails. Common first-run problems:
   - a missing Cloudflare token permission;
   - the Pages project not created;
   - a wrong `database_id`;
   - the MCP v1 migration (section 4).
3. Once the addresses exist, make sure the Google redirect URIs (section 3) match them exactly.

## 7. First sign-in and setup in the app

1. Open the web address and sign in with the `ADMIN_EMAIL` account. It is always admitted and is
   the admin. Everyone else needs an invite.
2. To make the app open on the tutor screens (Students · Chats · Decks · Library), set the
   account's role to tutor from the admin page (`/admin`, the user's sheet).
3. **Audio:** `/admin/audio` sets the voice provider order. The default is MiniMax; add Azure or
   Google if they have those keys.
4. **Invite students:** Students → invite. Each invite link admits one person. Uninvited sign-ins
   land in the access requests list on `/admin`.
5. **Claude.ai connector** (if they use it): in claude.ai → Settings → Connectors → Add custom
   connector, enter `https://<mcp worker address>/mcp`, then sign in with the same Google account.
6. On a phone, open the web address and choose "Add to Home screen". It then works as an app,
   offline too.

## 8. Check that it works

Go through these with them:
1. Sign-in works.
2. Make a deck, add a word, and see its audio arrive (MiniMax) and its card study.
3. Ask Claude a question on a card.
4. Make a video call between two devices on different networks. Start a call game.
5. If e-mail is on, do an e-mail code sign-in.
6. Check the Claude.ai connector lists their decks.

## 9. Later: updates, hiding features, help

- **Getting new features from upstream:**
  1. Fetch upstream and merge it into their `main`.
  2. Resolve conflicts by keeping their instance values and taking everything else from upstream.
  3. Before pushing, diff upstream's `deploy.yml` and `worker/wrangler.toml` for **new secrets,
     queues, bindings or resources**, and add or create anything new.
  4. Run the checks, push, and watch the deploy. Migrations apply themselves.

  Suggest doing this every week or two; small merges are easier.
- **Hiding a feature they don't use:** there is no feature switch. Navigation is in
  `frontend/src/components/nav/tabs.ts` and the list on `frontend/src/pages/MorePage.tsx`. Keep
  such edits small and in their own commit, since they will conflict on later merges. Group classes
  can be turned off without code: set the worker var `GROUP_CLASSES = "off"` in
  `worker/wrangler.toml`.
- **Costs:** the admin's AI usage is at `/admin`, and `AI_DAILY_COST_CAP_USD` caps the daily AI
  spend (admins are exempt).
- **Where things are documented:** CLAUDE.md's "Where to find things" table, plus
  docs/ARCHITECTURE.md ("Addresses"), docs/AUTH.md, docs/MCP.md ("Setup") and docs/AUDIO.md
  ("Providers").
