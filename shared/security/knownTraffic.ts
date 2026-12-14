/**
 * Security-log traffic we know is ours or Google's, not an attacker (Dec 2026, weekly report 7–13 Dec).
 *
 * Two sources made the report's loudest flags that week:
 * - **Google Play's pre-launch robot.** Every Lab build on main goes to Play's internal testing track; Play then runs
 *   the app on Firebase Test Lab devices, whose traffic leaves from Google LLC addresses (AS15169: 66.102.8.x,
 *   192.178.15.x, 74.125.209.x, 66.249.80.x …) with the Lab app's own user agent (`okhttp/<version>`). The robot types
 *   made-up addresses into "Sign in with e-mail" and six random digits → "N wrong sign-in codes for test@example.com"
 *   and "one Google IP tried several accounts". No code was ever sent (unknown addresses: `no_live_code`), nobody got
 *   in.
 * - **CI runners** (GitHub Actions, Microsoft AS8075) running tests that reached production: the Lab app's Robolectric
 *   tests (`okhttp`, fixed 9 Dec by ProductionApiGuard.kt) and the web app's unit tests (`HappyDOM`, fixed by
 *   shared/testing/networkGuard.ts) — placeholder ids such as /api/notes/n1/audio, all 401.
 *
 * `knownTrafficSource` names such a row so the report can count it apart ("known: Play pre-launch robot ×N")
 * instead of flagging it. It is deliberately narrow (network AND user agent): a browser on a Google or Azure
 * address — a person on Google Fi, a VPN — is never matched.
 */

export type KnownTrafficSource = 'play_prelaunch_robot' | 'ci_runner';

export interface TrafficFacts {
  asn?: number | null;
  as_org?: string | null;
  user_agent?: string | null;
}

/** Google LLC (Firebase Test Lab, where Play's pre-launch report runs). */
export const GOOGLE_ASNS: ReadonlySet<number> = new Set([15169, 396982]);
/** Microsoft (GitHub Actions' hosted runners run on Azure). */
export const MICROSOFT_ASNS: ReadonlySet<number> = new Set([8075, 8068, 8069]);

const NATIVE_APP_UA = /^okhttp\//i;
const TEST_RUNNER_UA = /^okhttp\/|HappyDOM\/|jsdom\/|^node(-fetch)?(\/|$)|^undici/i;

function isNetwork(f: TrafficFacts, asns: ReadonlySet<number>, org: RegExp): boolean {
  return (typeof f.asn === 'number' && asns.has(f.asn)) || (!!f.as_org && org.test(f.as_org));
}

export function knownTrafficSource(f: TrafficFacts): KnownTrafficSource | null {
  const ua = (f.user_agent ?? '').trim();
  if (!ua) return null;
  if (NATIVE_APP_UA.test(ua) && isNetwork(f, GOOGLE_ASNS, /^google\b/i)) return 'play_prelaunch_robot';
  if (TEST_RUNNER_UA.test(ua) && isNetwork(f, MICROSOFT_ASNS, /^microsoft\b/i)) return 'ci_runner';
  return null;
}

/**
 * `email_code.verify_failed` path classes that mean someone typed a wrong code for a code that EXISTED — the only
 * ones that can be guessing (with `email_code.locked`, the 5th). `no_live_code` (no live code: never sent — an
 * address with no account —, expired, or already locked after 5 wrong tries), `raced` (a right code another verify
 * claimed first) and `system_account` cannot be.
 */
export const CODE_GUESS_PATH_CLASSES: readonly string[] = ['wrong_code'];

export function isRealCodeGuess(pathClass: string | null | undefined): boolean {
  return !!pathClass && CODE_GUESS_PATH_CLASSES.includes(pathClass);
}
