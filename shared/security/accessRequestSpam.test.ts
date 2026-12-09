import { describe, expect, it } from 'vitest';
import { accessRequestSpamReason } from './accessRequestSpam';

describe('accessRequestSpamReason', () => {
  it('flags the generated <name>.<5 digits>@gmail.com shape', () => {
    expect(accessRequestSpamReason({ email: 'alexmorgan.12345@gmail.com' })).toBe('generated_address');
    expect(accessRequestSpamReason({ email: ' AlexMorgan.01234@GMAIL.com ' })).toBe('generated_address');
    expect(accessRequestSpamReason({ email: 'samlee.99999@googlemail.com' })).toBe('generated_address');
  });

  it('leaves ordinary addresses alone', () => {
    for (const email of [
      'alex.morgan@gmail.com',
      'alexmorgan@gmail.com',
      'alexmorgan123@gmail.com',
      'alex.morgan.12345@gmail.com',
      'alexmorgan.1234@gmail.com',
      'alexmorgan.123456@gmail.com',
      'abc.12345@gmail.com',
      'alexmorgan.12345@example.com',
      'teacher.12345@school.example',
      '',
      'not-an-address',
    ]) {
      expect(accessRequestSpamReason({ email }), email).toBeNull();
    }
    expect(accessRequestSpamReason({ email: null })).toBeNull();
  });
});
