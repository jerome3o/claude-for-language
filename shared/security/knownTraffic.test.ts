import { describe, expect, it } from 'vitest';
import { isRealCodeGuess, knownTrafficSource } from './knownTraffic';

describe('knownTrafficSource', () => {
  it("names Play's pre-launch robot: the Lab app's okhttp from Google's network", () => {
    expect(knownTrafficSource({ asn: 15169, as_org: 'Google LLC', user_agent: 'okhttp/4.12.0' })).toBe('play_prelaunch_robot');
    expect(knownTrafficSource({ asn: null, as_org: 'Google LLC', user_agent: 'okhttp/5.0.0' })).toBe('play_prelaunch_robot');
  });

  it('names CI runners: test clients from Microsoft / Azure', () => {
    expect(knownTrafficSource({ asn: 8075, as_org: 'Microsoft Limited', user_agent: 'okhttp/4.12.0' })).toBe('ci_runner');
    expect(knownTrafficSource({ asn: 8075, as_org: 'Microsoft Corporation', user_agent: 'Mozilla/5.0 (X11; Linux x64) AppleWebKit/537.36 (KHTML, like Gecko) HappyDOM/20.6.0' })).toBe('ci_runner');
    expect(knownTrafficSource({ asn: 8075, as_org: 'Microsoft Corporation', user_agent: 'node' })).toBe('ci_runner');
  });

  it('never a browser, whatever the network; never a test client elsewhere', () => {
    expect(knownTrafficSource({ asn: 15169, as_org: 'Google LLC', user_agent: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/133.0.0.0 Mobile Safari/537.36' })).toBeNull();
    expect(knownTrafficSource({ asn: 8075, as_org: 'Microsoft Corporation', user_agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/144.0.0.0 Safari/537.36' })).toBeNull();
    expect(knownTrafficSource({ asn: 15704, as_org: 'Xfera Moviles SA', user_agent: 'okhttp/4.12.0' })).toBeNull(); // the Lab app on a phone
    expect(knownTrafficSource({ asn: 24940, as_org: 'Hetzner Online GmbH', user_agent: 'node' })).toBeNull();
    expect(knownTrafficSource({ asn: 15169, as_org: 'Google LLC', user_agent: '' })).toBeNull();
    expect(knownTrafficSource({})).toBeNull();
  });
});

describe('isRealCodeGuess', () => {
  it('only a wrong try at a code that existed', () => {
    expect(isRealCodeGuess('wrong_code')).toBe(true);
    for (const p of ['no_live_code', 'raced', 'system_account', '', null, undefined]) expect(isRealCodeGuess(p)).toBe(false);
  });
});
