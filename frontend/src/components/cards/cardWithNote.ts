import type { LocalCard, LocalNote } from '../../db/database';
import type { CardWithNote } from '../../types';

/** A device card + its note as the card editor (CardEditModal) takes them. */
export function cardWithNote(card: LocalCard, note: LocalNote): CardWithNote {
  return {
    ...card,
    note: {
      id: note.id,
      deck_id: note.deck_id,
      hanzi: note.hanzi,
      pinyin: note.pinyin,
      english: note.english,
      audio_url: note.audio_url,
      audio_provider: note.audio_provider,
      fun_facts: note.fun_facts,
      context: note.context,
      sentence_clue: note.sentence_clue || null,
      sentence_clue_pinyin: note.sentence_clue_pinyin || null,
      sentence_clue_translation: note.sentence_clue_translation || null,
      sentence_clue_audio_url: note.sentence_clue_audio_url || null,
      multiple_choice_options: note.multiple_choice_options || null,
      pinyin_only: note.pinyin_only || 0,
      alternatives: note.alternatives || null,
      image_key: note.image_key ?? null,
      image_source: note.image_source ?? null,
      image_status: note.image_status ?? null,
      created_at: note.created_at,
      updated_at: note.updated_at,
    },
  };
}
