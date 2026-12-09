import { describe, expect, it } from 'vitest';
import { apiBaseFor } from './apiBase';

const OLD_API = 'https://chinese-learning-api.jeromeswannack.workers.dev';

describe('apiBaseFor', () => {
  it('sends the custom-domain web app to the custom-domain API', () => {
    expect(apiBaseFor('zh.jeromelanguage.com', OLD_API)).toBe('https://api.jeromelanguage.com');
    expect(apiBaseFor('zh.jeromelanguage.com', undefined)).toBe('https://api.jeromelanguage.com');
  });

  it('keeps every other host on the build API (existing installs unchanged)', () => {
    expect(apiBaseFor('chinese-learning-2x9.pages.dev', OLD_API)).toBe(OLD_API);
    expect(apiBaseFor('abc123.chinese-learning-2x9.pages.dev', OLD_API)).toBe(OLD_API);
    expect(apiBaseFor('jeromelanguage.com', OLD_API)).toBe(OLD_API);
    expect(apiBaseFor('evil-zh.jeromelanguage.com', OLD_API)).toBe(OLD_API);
    expect(apiBaseFor('constructor', OLD_API)).toBe(OLD_API);
  });

  it('uses the dev proxy when no build API is set', () => {
    expect(apiBaseFor('localhost', undefined)).toBe('');
    expect(apiBaseFor(undefined, '')).toBe('');
  });
});
