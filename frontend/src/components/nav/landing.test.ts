import { describe, it, expect } from 'vitest';
import { resolveLanding, LANDING_PATHS } from './landing';

describe('resolveLanding', () => {
  it('honours an explicit "Start on" whatever the layout', () => {
    expect(resolveLanding('students', 'learner')).toBe('students');
    expect(resolveLanding('decks', 'teacher_only')).toBe('decks');
    expect(resolveLanding('study', 'tutor_account')).toBe('study');
  });

  it('Automatic follows the layout: a learner on Study, a teacher on Students', () => {
    expect(resolveLanding(null, 'learner')).toBe('study');
    expect(resolveLanding(undefined, 'learner')).toBe('study');
    expect(resolveLanding(null, 'teacher')).toBe('students');
    expect(resolveLanding(null, 'teacher_only')).toBe('students');
    expect(resolveLanding(null, 'tutor_account')).toBe('students');
    expect(resolveLanding('nonsense', 'learner')).toBe('study');
  });

  it('maps every landing to a route', () => {
    expect(LANDING_PATHS.study).toBe('/');
    expect(LANDING_PATHS.students).toBe('/connections');
    expect(LANDING_PATHS.decks).toBe('/decks');
  });
});
