/**
 * "⚡ Study it today" — choose the card (docs/STUDY_SESSION.md "Hold ⚡ to choose the card"). Jerome, Nov 2026,
 * on the homework pass for 哪有哪有: "Sometimes when I want something studied today I have an opinion on which card
 * form. For this card I need to quickly match the situation to what I say in Chinese … so I want the English → Hanzi
 * card, not the listening card. On the Study-today buttons, ANYWHERE in the app: a TAP keeps doing what it does now
 * (the listening card), but a LONG PRESS opens a little menu to select which card(s) to study today."
 *
 * A tap is unchanged (study-today.ts `studyTodayPlan`). A long press (right-click / Shift+F10 on a desktop) opens ONE
 * picker: the word's three card types — what each trains, its state on this device —, multi-select, the tap's choice
 * (or what is in today's pocket already) ticked. Saving makes a CARD-LEVEL bump (bumps.ts `card_types`) of exactly
 * the ticked types; on a word already bumped it adds / removes types, and unticking everything takes it out of today.
 *
 * Pure; web components/bumps/BumpPicker.tsx and the Lab app (core BumpPicker.kt, parity-tested by
 * android-lab/parity/fixtures/bump-picker.ts) both read it.
 */
import { BUMP_CARD_TYPE_ORDER, normalizeBumpCardTypes } from './bumps';
import { siblingTile, type SiblingCardInput, type SiblingContext } from './sibling-status';

/** The picker's order: production first (what he will SAY), then listening, then reading. */
export const BUMP_PICKER_ORDER = ['meaning_to_hanzi', 'audio_to_hanzi', 'hanzi_to_meaning'] as const;

/** Each card type's name in the picker — by its prompt, the same as other-card-types.ts — and the one line "what it trains". */
export const BUMP_PICKER_TYPES: Readonly<Record<string, { title: string; trains: string }>> = {
  meaning_to_hanzi: { title: 'English → 中文', trains: 'Say it — production' },
  audio_to_hanzi: { title: 'Audio → 中文', trains: 'Understand it — listening' },
  hanzi_to_meaning: { title: '汉字 → meaning', trains: 'Read it — recognition' },
};

export function bumpPickerTitle(cardType: string): string {
  return BUMP_PICKER_TYPES[cardType]?.title ?? cardType;
}

export interface BumpPickerRow {
  card_type: string;
  /** The card's id; null when the word has no card of this type (or isn't on the device yet). */
  card_id: string | null;
  title: string;
  trains: string;
  /** The card's state on this device (sibling-status.ts line: "Not started", "Due today", "Known · next in 3mo", "Suspended"…). */
  state: string;
  /** In today's ⚡ pocket now (not yet reviewed since the bump). */
  in_today: boolean;
  /** Ticked when the picker opens. */
  checked: boolean;
  /** Can't be chosen: the word has no such card (no audio → no listening card) or the card is suspended / snoozed. */
  disabled: boolean;
}

export interface BumpPickerInput {
  /** The note's cards on the device; empty = not here yet (a word just added): three NEW cards. */
  cards: ReadonlyArray<SiblingCardInput>;
  /** The card types in today's pocket (still to review since the bump); null = the word isn't bumped. */
  inToday: readonly string[] | null;
  /** What a TAP would bump (study-today.ts plan): its card types, null = the whole note. */
  tapTypes: readonly string[] | null;
  ctx: Pick<SiblingContext, 'cutoffMs' | 'today' | 'holds'>;
}

const NEW_LINE = 'Not started';

function missingLine(cardType: string): string {
  return cardType === 'audio_to_hanzi' ? 'No audio for this word' : 'No card of this type';
}

/** The picker's rows, in BUMP_PICKER_ORDER. */
export function bumpPickerRows(input: BumpPickerInput): BumpPickerRow[] {
  const onDevice = input.cards.length > 0;
  const today = new Set(input.inToday ?? []);
  const rows = BUMP_PICKER_ORDER.map(type => {
    const meta = BUMP_PICKER_TYPES[type];
    const card = input.cards
      .filter(c => c.card_type === type)
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))[0];
    if (!onDevice) {
      return { card_type: type, card_id: null, title: meta.title, trains: meta.trains, state: NEW_LINE, in_today: false, checked: false, disabled: false };
    }
    if (!card) {
      return { card_type: type, card_id: null, title: meta.title, trains: meta.trains, state: missingLine(type), in_today: false, checked: false, disabled: true };
    }
    const tile = siblingTile(card, { cutoffMs: input.ctx.cutoffMs, today: input.ctx.today, holds: input.ctx.holds, inToday: new Set(), canBump: true });
    const held = tile.status === 'suspended' || tile.status === 'snoozed';
    return {
      card_type: type, card_id: card.id, title: meta.title, trains: meta.trains, state: tile.line, in_today: today.has(type), checked: false, disabled: held,
    };
  });
  const ticks = new Set(bumpPickerDefaults(rows, input.inToday, input.tapTypes));
  return rows.map(r => ({ ...r, checked: ticks.has(r.card_type) }));
}

/**
 * The card types ticked when the picker opens: what is in today's pocket already, else what a tap would bump
 * (the whole note = every card type it has). Disabled rows are never ticked.
 */
export function bumpPickerDefaults(
  rows: ReadonlyArray<Pick<BumpPickerRow, 'card_type' | 'disabled'>>,
  inToday: readonly string[] | null,
  tapTypes: readonly string[] | null
): string[] {
  const usable = rows.filter(r => !r.disabled).map(r => r.card_type);
  const want = inToday !== null ? inToday : tapTypes ?? usable;
  return (BUMP_CARD_TYPE_ORDER as readonly string[]).filter(t => want.includes(t) && usable.includes(t));
}

/** What saving the picker does to today's pocket. */
export type BumpPickerChange = { action: 'none' } | { action: 'clear' } | { action: 'set'; card_types: string[] };

/**
 * `inToday` = the pocket's card types now (null = not bumped); `picked` = the ticked types.
 *   - nothing ticked → take it out of today (or nothing, when it wasn't in);
 *   - the same types as now → nothing;
 *   - else a card-level bump of exactly the ticked types (types finished since an older bump and ticked again
 *     come back: he asked for them).
 */
export function bumpPickerChange(inToday: readonly string[] | null, picked: readonly string[]): BumpPickerChange {
  const want = normalizeBumpCardTypes(picked);
  if (!want) return inToday !== null ? { action: 'clear' } : { action: 'none' };
  const have = normalizeBumpCardTypes(inToday ?? []);
  if (inToday !== null && have && have.length === want.length && have.every((t, i) => t === want[i])) return { action: 'none' };
  return { action: 'set', card_types: want };
}

/** The picker's main button. */
export function bumpPickerButtonLabel(inToday: readonly string[] | null, picked: readonly string[]): string {
  const change = bumpPickerChange(inToday, picked);
  if (change.action === 'clear') return 'Take it out of today';
  if (change.action === 'none') return inToday !== null ? 'Done' : 'Choose a card';
  const n = change.card_types.length;
  const what = n === 1 ? bumpPickerTitle(change.card_types[0]) : `${n} cards`;
  return `⚡ Study ${what} today`;
}

/**
 * The toast after saving: "⚡ English → 中文 of 哪有哪有 added to today" (the tap's "⚡ Listening card of 银行 added to
 * today"), "⚡ 2 cards of 哪有哪有 added to today", "⚡ English → 中文 of 3 words added to today"; taken out:
 * "Taken out of today"; nothing changed: ''.
 */
export function bumpPickerSavedMessage(picked: readonly string[], setHanzi: readonly string[], set: number, cleared: number): string {
  if (set > 0) {
    const types = normalizeBumpCardTypes(picked) ?? [];
    const what = types.length === 1 ? (types[0] === 'audio_to_hanzi' ? 'Listening card' : bumpPickerTitle(types[0])) : `${types.length} cards`;
    const named = setHanzi.filter(Boolean);
    const whose = set === 1 && named.length === 1 ? named[0] : `${set} words`;
    return `⚡ ${what} of ${whose} added to today`;
  }
  if (cleared > 0) return cleared === 1 ? 'Taken out of today' : `${cleared} words taken out of today`;
  return '';
}

/** The picker's heading: "Study 哪有哪有 today" ("Study 3 words today" for several). */
export function bumpPickerHeading(hanzi: string, words = 1): string {
  return words > 1 ? `Study ${words} words today` : hanzi ? `Study ${hanzi} today` : 'Study it today';
}

/**
 * A ⚡ button that is ON, from the pocket's card types: "⚡ Listening card today ✓" (the tap's usual choice),
 * "⚡ English → 中文 today ✓", "⚡ 2 cards today ✓", the whole note "⚡ Today ✓".
 */
export function bumpedTypesLabel(cardTypes: readonly string[] | null | undefined): string {
  const types = normalizeBumpCardTypes(cardTypes);
  if (!types) return '⚡ Today ✓';
  if (types.length === 1) return types[0] === 'audio_to_hanzi' ? '⚡ Listening card today ✓' : `⚡ ${bumpPickerTitle(types[0])} today ✓`;
  return `⚡ ${types.length} cards today ✓`;
}

/**
 * The muted line under an ON ⚡ (only for an unstarted word, whose other cards come later with the daily new
 * cards): '' for a started word, the whole note, or when every card type of the word is in today.
 */
export function bumpedTypesHint(cardTypes: readonly string[] | null | undefined, noteCardTypes: readonly string[], started: boolean): string {
  const types = normalizeBumpCardTypes(cardTypes);
  if (started || !types) return '';
  const have = noteCardTypes.length > 0 ? noteCardTypes : BUMP_CARD_TYPE_ORDER;
  const left = have.filter(t => !types.includes(t)).length;
  if (left === 0) return '';
  return left === 1 ? 'Its other card comes later, with your daily new cards.' : 'Its other cards come later, with your daily new cards.';
}

/** The quiet cue under a ⚡ the first few times: once per app session, until the picker has been opened once. */
export const BUMP_HOLD_HINT = 'Hold ⚡ to choose the card';
export const BUMP_HOLD_HINT_SESSIONS = 5;

export function showBumpHoldHint(sessionsShown: number, opened: boolean): boolean {
  return !opened && sessionsShown < BUMP_HOLD_HINT_SESSIONS;
}

/** How the picker was opened (analytics `via`; sheet = inside a card's actions sheet — Find a card, the Decks search, the Add tab). */
export const BUMP_PICKER_VIAS = ['long_press', 'right_click', 'keyboard', 'sheet'] as const;
export type BumpPickerVia = (typeof BUMP_PICKER_VIAS)[number];

/** The analytics `types` token: the card types in card-type order joined with '/' (the whole note → 'whole'). */
export function bumpTypesProp(cardTypes: readonly string[] | null | undefined): string {
  const types = normalizeBumpCardTypes(cardTypes);
  return types ? types.join('/') : 'whole';
}
