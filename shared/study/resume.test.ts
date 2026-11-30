import { describe, expect, it } from 'vitest';
import { RESUME_POINT_VERSION, restoredAnswer, resumeAnswerFields, type StudyResumePoint } from './resume';

const base = { day: '2026-11-30', scope: 'all', card_id: 'c1', revealed: true, elapsed_ms: 4_000 };
/** What the study screen saves, then reads back (localStorage = JSON). */
function roundTrip(point: StudyResumePoint): StudyResumePoint {
  return JSON.parse(JSON.stringify(point)) as StudyResumePoint;
}

describe('resume point: how the answer was given', () => {
  it('a read card take with a sentence comes back as its "You said", never as a typed answer', () => {
    const said = '它是一个内心强大的人';
    const saved = roundTrip({ ...base, answer: '', ...resumeAnswerFields({ cardType: 'hanzi_to_meaning', answer: '', takeTranscript: said }) });
    expect(saved.v).toBe(RESUME_POINT_VERSION);
    expect(saved.answer_mode).toBe('take');
    const back = restoredAnswer(saved, 'hanzi_to_meaning');
    expect(back).toMatchObject({ mode: 'take', takeTranscript: said, answer: '', spokenText: null });
  });

  it('a typed answer on meaning → hanzi stays typed', () => {
    const saved = roundTrip({ ...base, answer: '墙大', ...resumeAnswerFields({ cardType: 'meaning_to_hanzi', answer: '墙大', spokenText: null }) });
    expect(saved.answer_mode).toBe('typed');
    expect(restoredAnswer(saved, 'meaning_to_hanzi')).toMatchObject({ mode: 'typed', answer: '墙大', spokenText: null });
  });

  it('a spoken answer on meaning → hanzi comes back spoken, with its review flag and example', () => {
    const said = '它是一个内心强大的人';
    const saved = roundTrip({
      ...base,
      answer: said,
      ...resumeAnswerFields({ cardType: 'meaning_to_hanzi', answer: said, spokenText: said, spokenReviewed: true, exampleKey: 'row-1' }),
    });
    expect(saved).toMatchObject({ answer_mode: 'spoken', spoken_text: said, spoken_reviewed: true, example_key: 'row-1' });
    expect(restoredAnswer(saved, 'meaning_to_hanzi')).toEqual({
      answer: said, mode: 'spoken', spokenText: said, spokenReviewed: true, exampleKey: 'row-1', practiceSaid: null, takeTranscript: null,
    });
  });

  it('a transcript edited in the box is typed (spoken only while the box holds exactly it)', () => {
    const fields = resumeAnswerFields({ cardType: 'audio_to_hanzi', answer: '强大', spokenText: '墙大' });
    expect(fields.answer_mode).toBe('typed');
    expect(fields.spoken_text).toBeUndefined();
  });

  it('a "Say it" practice transcript comes back on its own (the answer untouched)', () => {
    const saved = roundTrip({ ...base, answer: '', ...resumeAnswerFields({ cardType: 'meaning_to_hanzi', answer: '', practiceSaid: '强大' }) });
    expect(restoredAnswer(saved, 'meaning_to_hanzi')).toMatchObject({ mode: 'none', answer: '', practiceSaid: '强大' });
  });

  it('an older point (no v): a read card shows its answer as the take, a typing card keeps it typed', () => {
    const old: StudyResumePoint = { ...base, answer: '它是一个内心强大的人' };
    expect(restoredAnswer(old, 'hanzi_to_meaning')).toMatchObject({ mode: 'take', answer: '', takeTranscript: '它是一个内心强大的人' });
    expect(restoredAnswer(old, 'meaning_to_hanzi')).toMatchObject({ mode: 'typed', answer: '它是一个内心强大的人', spokenText: null });
    expect(restoredAnswer({ ...base, answer: '' }, 'hanzi_to_meaning').mode).toBe('none');
    expect(restoredAnswer(null, 'meaning_to_hanzi').mode).toBe('none');
  });

  it('a read card never gets a typed answer, even from a point that says typed', () => {
    const odd: StudyResumePoint = { ...base, answer: '强大', answer_mode: 'typed' };
    const back = restoredAnswer(odd, 'hanzi_to_meaning');
    expect(back.answer).toBe('');
    expect(back.mode).toBe('take');
  });
});
