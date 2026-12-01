import { describe, expect, it } from 'vitest';
import { addedCards, addedCardsHead, bumpedNotes, cardToolEffects, cardToolLines, earlierCardThreads, earlierCardThreadsLabel, parseCardToolResults, toolResultLink, undoEditFields } from './cardTools';

const EDIT = {
  tool: 'edit_current_card',
  success: true,
  data: { note: { id: 'n1', hanzi: '银行', fun_facts: '银 silver · 行 business', updated_at: '2026-11-03T10:00:00Z', deck_id: 'd1' }, changes: { fun_facts: '银 silver · 行 business', sentence_clue_pinyin: 'x' } },
};

describe('card tools in a card thread', () => {
  it('parses the stored results, dropping anything unreadable', () => {
    expect(parseCardToolResults(null)).toEqual([]);
    expect(parseCardToolResults('nope')).toEqual([]);
    expect(parseCardToolResults('{"tool":"x"}')).toEqual([]);
    expect(parseCardToolResults(JSON.stringify([{ tool: 'bump_cards', success: true, data: { bumped: ['银行'] } }, { nope: 1 }, { tool: 'x', success: 'yes', error: 'bad' }]))).toEqual([
      { tool: 'bump_cards', success: true, data: { bumped: ['银行'] } },
      { tool: 'x', success: false, error: 'bad' },
    ]);
  });

  it('what the device does: the edited note, a delete, cards made, lessons, bumps — failures ignored', () => {
    const results = parseCardToolResults(
      JSON.stringify([
        EDIT,
        { tool: 'create_flashcards', success: true, data: { created: [{ hanzi: '存钱' }, { hanzi: '取钱' }], count: 2 } },
        { tool: 'create_flashcards', success: false, error: 'Target deck not found' },
        { tool: 'create_custom_lesson', success: true, data: { title: '银行 vs 很行' } },
        { tool: 'bump_cards', success: true, data: { bumped: ['存钱', '存钱'], already_bumped: ['取钱'] } },
        { tool: 'delete_current_card', success: true },
      ]),
    );
    expect(cardToolEffects(results)).toEqual({
      edited: { hanzi: '银行', fun_facts: '银 silver · 行 business', updated_at: '2026-11-03T10:00:00Z' },
      deleted: true,
      cardsAdded: 2,
      lessons: 1,
      bumped: ['存钱'],
    });
    expect(cardToolEffects([])).toEqual({ edited: null, deleted: false, cardsAdded: 0, lessons: 0, bumped: [] });
  });

  it('one line per result: the edit offers Undo, failures say why', () => {
    const lines = cardToolLines(
      parseCardToolResults(
        JSON.stringify([
          EDIT,
          { tool: 'create_flashcards', success: true, data: { created: [{ hanzi: '存钱' }], count: 1 } },
          { tool: 'create_custom_lesson', success: true, data: { title: '存钱和取钱' } },
          { tool: 'bump_cards', success: true, data: { bumped: [], already_bumped: ['银行'] } },
          { tool: 'bump_cards', success: true, data: { bumped: [], already_bumped: [] } },
          { tool: 'delete_current_card', success: true },
          { tool: 'edit_current_card', success: false, error: 'Failed to update note' },
          { tool: 'search_cards', success: true },
        ]),
      ),
    );
    expect(lines).toEqual([
      { kind: 'edited', text: '✓ Claude edited this card · explanation, example sentence', undo: true, link: { kind: 'edited', target: 'card', id: 'n1', path: '/cards/n1', label: 'Open card', aria: 'Open the card 银行' } },
      { kind: 'added', text: '✓ Added 1 card: 存钱', undo: false, head: '✓ Added 1 card', cards: [] },
      // An old row without the lesson's id: a plain line pointing at the page.
      { kind: 'lesson', text: '🎓 Mini lesson made: 存钱和取钱 — it’s on your Mini Lessons page', undo: false },
      // No note id for 银行 in the result: Up next's "⚡ Today" list.
      { kind: 'bumped', text: '⚡ Already in today’s study: 银行', undo: false, link: { kind: 'bumped', target: 'up_next', id: null, path: '/up-next', label: 'See today', aria: 'See today’s study list' } },
      { kind: 'deleted', text: '🗑 Claude deleted this card', undo: false },
      { kind: 'failed', text: '✗ Couldn’t edit this card: Failed to update note', undo: false },
    ]);
  });

  it('the cards Claude added carry their note ids, from a card thread (created) or any other chat (notes)', () => {
    const card = { created: [{ id: 'n1', hanzi: ' 机会 ', pinyin: 'jīhuì', english: 'opportunity', deck_id: 'd9' }, { id: 'n2', hanzi: '难得' }, { id: 'n1', hanzi: '机会' }, { hanzi: '没有' }, { id: 'n3' }, 4], count: 2, targetDeckId: 'd1', deck_name: 'From Claude' };
    expect(addedCards(card)).toEqual([
      { note_id: 'n1', hanzi: '机会', pinyin: 'jīhuì', english: 'opportunity', deck_id: 'd1', deck_name: 'From Claude' },
      { note_id: 'n2', hanzi: '难得', pinyin: null, english: null, deck_id: 'd1', deck_name: 'From Claude' },
    ]);
    const coach = { deck_id: 'd2', deck_name: 'HSK 2', deck_source_key: null, notes: [{ id: 'n4', hanzi: '这次机会很难得。', pinyin: 'zhè cì jīhuì hěn nándé.', english: '' }] };
    expect(addedCards(coach)).toEqual([{ note_id: 'n4', hanzi: '这次机会很难得。', pinyin: 'zhè cì jīhuì hěn nándé.', english: null, deck_id: 'd2', deck_name: 'HSK 2' }]);
    expect(addedCards({ count: 3 })).toEqual([]);
    expect(addedCards(undefined)).toEqual([]);
    expect(addedCardsHead(1)).toBe('✓ Added 1 card');
    expect(addedCardsHead(2)).toBe('✓ Added 2 cards');
    const [line] = cardToolLines([{ tool: 'create_flashcards', success: true, data: card }]);
    expect(line).toMatchObject({ kind: 'added', head: '✓ Added 2 cards' });
    expect(line.cards!.map((c) => c.hanzi)).toEqual(['机会', '难得']);
  });

  it('every line links to what it made: the lesson, the card(s), today, the edited card', () => {
    const lesson = { tool: 'create_custom_lesson', success: true, data: { lesson_id: 'L 1', title: ' 治理 vs 这里：听力辨音 ' } };
    const lines = cardToolLines([lesson]);
    expect(lines).toEqual([
      {
        kind: 'lesson',
        text: '🎓 Mini lesson made: 治理 vs 这里：听力辨音',
        undo: false,
        link: { kind: 'lesson', target: 'lesson', id: 'L 1', path: '/lessons/L%201/play?from=claude', label: 'Start', aria: 'Start the mini lesson 治理 vs 这里：听力辨音' },
      },
    ]);
    // One card → its hub; several → the deck; several with no deck → plain.
    const one = { tool: 'create_flashcards', success: true, data: { notes: [{ id: 'n4', hanzi: '治理' }], deck_id: 'd2', deck_name: 'From Claude' } };
    expect(toolResultLink(one)).toMatchObject({ kind: 'card', target: 'card', path: '/cards/n4', label: 'Open card' });
    const two = { tool: 'create_flashcards', success: true, data: { created: [{ id: 'a', hanzi: '治理' }, { id: 'b', hanzi: '这里' }], targetDeckId: 'd1', deck_name: 'From Claude' } };
    expect(toolResultLink(two)).toMatchObject({ kind: 'cards', target: 'deck', id: 'd1', path: '/decks/d1', label: 'Open deck', aria: 'Open the deck From Claude with the new cards' });
    expect(toolResultLink({ tool: 'create_flashcards', success: true, data: { count: 2 } })).toBeNull();
    // ⚡: one word (its note found) → the card; several, or none found → Up next's "⚡ Today".
    expect(toolResultLink({ tool: 'bump_cards', success: true, data: { bumped: ['银行'], bumped_notes: [{ note_id: 'n1', hanzi: '银行' }] } })).toMatchObject({ kind: 'bumped', target: 'card', path: '/cards/n1' });
    expect(toolResultLink({ tool: 'bump_cards', success: true, data: { bumped: ['银行'], pocket: [{ note_id: 'n9', hanzi: '学生' }, { note_id: 'n1', hanzi: '银行' }] } })).toMatchObject({ target: 'card', id: 'n1' });
    expect(toolResultLink({ tool: 'bump_cards', success: true, data: { bumped: ['银行', '学生'] } })).toMatchObject({ kind: 'bumped', target: 'up_next', id: null, path: '/up-next', label: 'See today' });
    expect(toolResultLink({ tool: 'bump_cards', success: true, data: { bumped: [] } })).toBeNull();
    // Failures, deletes and a card this reply deleted: no link.
    expect(toolResultLink({ tool: 'create_custom_lesson', success: false })).toBeNull();
    expect(toolResultLink({ tool: 'delete_current_card', success: true, data: { deletedNoteId: 'n1' } })).toBeNull();
    const del = { tool: 'delete_current_card', success: true, data: { deletedNoteId: 'n1' } };
    expect(cardToolLines([EDIT, del])[0].link).toBeUndefined();
    expect(bumpedNotes({ bumped_notes: [{ note_id: ' n1 ', hanzi: '银行' }, { note_id: 'n1', hanzi: '银行' }, { hanzi: 'x' }, 3] })).toEqual([{ note_id: 'n1', hanzi: '银行' }]);
  });

  it('Undo puts back only the fields the edit changed', () => {
    expect(undoEditFields({ hanzi: '银行', fun_facts: null, pinyin: 'yínháng' }, { hanzi: '银行', fun_facts: 'new', pinyin: 'yínhang', updated_at: 'x' })).toEqual({ fun_facts: '', pinyin: 'yínháng' });
    expect(undoEditFields({ english: 'bank' }, {})).toEqual({});
  });

  it("the sheet's earlier threads: this card's, not archived, not the one on screen, newest first", () => {
    const t = (id: string, noteId: string, at: string | null, extra: object = {}) => ({ id, context_kind: 'card', context: { kind: 'card', note_id: noteId }, last_message_at: at, created_at: '2026-11-01T00:00:00Z', ...extra });
    const list = [t('a', 'n1', '2026-11-02T10:00:00Z'), t('b', 'n1', '2026-11-03T10:00:00Z'), t('c', 'n2', '2026-11-03T11:00:00Z'), t('d', 'n1', null, { archived: true }), t('e', 'n1', null), t('cur', 'n1', '2026-11-03T12:00:00Z')];
    expect(earlierCardThreads(list, 'n1', 'cur').map((x) => x.id)).toEqual(['b', 'a', 'e']);
    expect(earlierCardThreadsLabel('银行', 0)).toBeNull();
    expect(earlierCardThreadsLabel('银行', 1)).toBe('Earlier about 银行 · 1 chat');
    expect(earlierCardThreadsLabel('银行', 3)).toBe('Earlier about 银行 · 3 chats');
  });
});
