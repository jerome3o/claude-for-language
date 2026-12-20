/**
 * In-call activities: small two-person exercises played together inside a
 * video call (docs/VIDEO_CALLS.md "In-call activities").
 *
 * An activity is a SPEC (hand-written content in ./catalogue.ts, keyed by
 * level / topic) played as a SESSION: one shared state machine that the call
 * room (CallRoom Durable Object) owns. Clients send actions, the room runs
 * `reduceActivity` (./engine.ts) and broadcasts the whole session after every
 * change, so both people always see the same thing and a reload / reconnect
 * just gets the session again in `welcome`.
 *
 * Each person has a ROLE, `a` or `b` (what they are depends on the kind:
 * describer / guesser, asker / answerer, speaker A / speaker B). The HOST —
 * the tutor of the call's relationship, else whoever started it — controls
 * the session (skip, reset, swap roles, next); either person may end it.
 * In a solo test call one person holds both roles.
 *
 * The spec rides inside the session, so a client never needs the same
 * catalogue version as the room (and generated activities can come later).
 */

import type { MahjongPublic } from '../mahjong/call';
import type { GeoCallData, GeoCallMode } from './geography';

export type ActivityKind = 'describe' | 'info_gap' | 'roleplay' | 'build' | 'quiz' | 'dictation' | 'review' | 'arrange' | 'directions' | 'booking' | 'numbers' | 'errand' | 'haggle' | 'bill' | 'scenario' | 'showme' | 'twenty' | 'shop' | 'draw' | 'meet' | 'mahjong' | 'geography';
/** The kinds the catalogue has samples of (`review` is built per call, `directions` from a city — neither in the catalogue). */
export const ACTIVITY_KINDS: ActivityKind[] = ['describe', 'info_gap', 'roleplay', 'build', 'quiz', 'dictation', 'arrange', 'booking', 'numbers', 'errand', 'haggle', 'bill', 'scenario', 'showme', 'twenty', 'shop', 'draw', 'meet', 'geography'];

export type ActivityRole = 'a' | 'b';
/** 'advanced' (高, HSK5+) came with the scenario games (Dec 2026). */
export type ActivityLevel = 'beginner' | 'elementary' | 'intermediate' | 'advanced';

/** Picker sub-menu a game sits in. Life (生活) categories, travel (旅游), and drills (练习: numbers, quizzes…). */
export type GameCategory =
  | 'social' // 基本交际 Meeting people
  | 'food' // 吃饭 Eating & drinking
  | 'shopping' // 购物 Shopping & paying
  | 'transport' // 交通 Getting around
  | 'home' // 住 Home & housing
  | 'health' // 健康 Health
  | 'services' // 办事 Errands & services (bank, SIM, post, haircut, gym)
  | 'school_work' // 学校和工作 School & work
  | 'seasons' // 天气和节日 Weather & festivals
  | 'travel' // 旅游 A trip to China (ordered by travel_step 1–14)
  | 'drills'; // 练习 Word & number games (the older non-scenario kinds)

/** A word / phrase with its reading and meaning. */
export interface ActivityWord {
  hanzi: string;
  pinyin: string;
  english: string;
}

interface SpecBase {
  /** Stable id, e.g. "describe-food-1". */
  id: string;
  title: string;
  /** Chinese title shown under the English one. */
  title_zh?: string;
  level: ActivityLevel;
  topic: string;
  /** One line: what the two of you do. */
  summary: string;
  /** What each role is called in this activity. */
  role_names: { a: string; b: string };
  /** The role the tutor takes when the session starts (the student gets the other). */
  tutor_role: ActivityRole;
  /** The picker sub-menu (./menu.ts `gameCategoryOf`; the older specs get theirs from `GAME_CATEGORY_BY_ID`). */
  category?: GameCategory;
  /** 1–14: where on the trip a `travel` game sits (the travel menu is ordered by it). */
  travel_step?: number;
}

/** A describes the thing in Chinese (without saying it); B picks it from up to `DESCRIBE_OPTION_COUNT`. */
export interface DescribeSpec extends SpecBase {
  kind: 'describe';
  items: (ActivityWord & { emoji: string; /** Words A might use. */ hints?: string[] })[];
  /** Extra wrong options from the same category (never a round's answer), so the guesser has more to choose from. */
  distractors?: ActivityWord[];
  /** Reading + meaning of the hint words ("words you needed" → + Add as card). */
  glossary?: ActivityWord[];
}

/** How many options a describe round shows the guesser (fewer when the spec has fewer words). */
export const DESCRIBE_OPTION_COUNT = 8;

/**
 * Information gap: a small table; each person sees only their half and fills
 * the other half by asking. `owner` = who can SEE the cell; the other person
 * fills it in from `choices`.
 */
export interface InfoGapSpec extends SpecBase {
  kind: 'info_gap';
  /** What to ask, e.g. "Ask: 小红星期六上午做什么？". */
  prompt: string;
  /** A question pattern each side can use. */
  phrases?: ActivityWord[];
  columns: string[];
  rows: { label: string; cells: { value: string; owner: ActivityRole }[] }[];
  /** Everything a blank can be filled with (all the values plus a few distractors). */
  choices: ActivityWord[];
}

/** A scripted dialogue; each person reads their part, turn by turn. */
export interface RoleplaySpec extends SpecBase {
  kind: 'roleplay';
  setting: string;
  /** Who A and B are in the story (e.g. 服务员 / 客人). */
  speakers: { a: string; b: string };
  lines: (ActivityWord & { speaker: ActivityRole })[];
}

/** Put scrambled tiles in order together; then each says the sentence aloud. */
export interface BuildSpec extends SpecBase {
  kind: 'build';
  items: { tiles: string[]; pinyin: string; english: string }[];
}

/** The asker pushes a question; the answerer picks; the asker marks it. */
export interface QuizSpec extends SpecBase {
  kind: 'quiz';
  questions: {
    /** Shown to both (may be empty for a pure listening question). */
    prompt: string;
    /** Played aloud (TTS) on both devices when asked, text hidden until the reveal. */
    audio?: string;
    options: string[];
    /** Index into options. */
    answer: number;
    explanation?: string;
  }[];
}

/** The asker says a word (or plays it); the writer types it; the asker sees it live and marks it. */
export interface DictationSpec extends SpecBase {
  kind: 'dictation';
  items: ActivityWord[];
}

/** Why an item is on the Review list. */
export type ReviewSource = 'recording' | 'flag' | 'needs_work';

/** One thing to go through together: a recording from the "Needs your ear" queue, a flagged card, an earlier needs-work mark. */
export interface ReviewItem extends ActivityWord {
  /** Stable id: the review event id (recordings, needs-work) or the flag id. */
  id: string;
  source: ReviewSource;
  /** The review event of the recording (null for a flag on a word with no recording). */
  event_id: string | null;
  flag_id: string | null;
  note_id: string;
  /** R2 key of the student's take / of the card's reference clip (played on both devices). */
  recording_key: string | null;
  reference_key: string | null;
  /** Why it's here ("Heard: 音响", "Sounded off: 银 (tone)", "Flagged: …"). */
  labels: string[];
  transcript: string | null;
  /** Characters that sounded off: char + tone | sound | missing | extra. */
  weak: { char: string; kind: string }[];
  flag_message: string | null;
  /** The tutor's mark when the list was made. */
  mark: { status: 'listened' | 'needs_work'; comment: string | null } | null;
  recorded_at: string | null;
}

/**
 * Review together (docs/RECORDING_REVIEW.md "In the call"): built by the room from the student's
 * "Needs your ear" queue, open card flags and the tutor's recent needs-work marks — not in the catalogue.
 * `round` = the selected item; either person selects and plays; the tutor marks.
 */
export interface ReviewSpec extends SpecBase {
  kind: 'review';
  items: ReviewItem[];
}

/** One round of 🧭 Directions: get from a start to a target in the city ("去银行"). */
export interface DirectionsPlace {
  /** Landmark id in the city (shared/directions/cities.ts). */
  target: string;
  /** Spawn id: where the walker starts. */
  start: string;
  zh: string;
  pinyin: string;
  en: string;
}

/**
 * 🧭 Directions (city walk, web only — docs/VIDEO_CALLS.md "In-call activities → Directions"): A walks a
 * 3D city (pointer lock + WASD) and B, who has the map and sees what A sees, guides them there in
 * Chinese. Built by the room from a city (`directions:<city id>`), never in the catalogue. The walker's
 * pose travels as light `pose` messages, never through this state machine.
 */
export interface DirectionsSpec extends SpecBase {
  kind: 'directions';
  /** City id (shared/directions/cities.ts). */
  city: string;
  places: DirectionsPlace[];
}

/**
 * 🀄 Mahjong (docs/MAHJONG.md "In a call"): built by the room (`mahjong`), never in the catalogue. This state
 * machine only carries the PUBLIC side (`data.mahjong`: the lobby's seats and rules, the running scores, one line per
 * hand); the wall and every hand live in the room's private storage and travel as per-person `mahjong` views.
 */
export interface MahjongSpec extends SpecBase {
  kind: 'mahjong';
}

// ------------------------------------------------------------------ arrange the room (摆一摆)

/**
 * A fixed thing drawn on both boards (window, door, bed, table…): a landmark the guide's
 * instructions name. `x` / `y` = its centre in board units; `r` = clockwise degrees (0 / 90 / 180 / 270).
 * `under`: a piece may be put UNDER it (a table, a bed) — only in a top-down scene.
 */
export interface ArrangeFixture extends ActivityWord {
  id: string;
  /** Key into ARRANGE_SHAPES (an unknown shape draws as a plain labelled box). */
  shape: string;
  x: number;
  y: number;
  w: number;
  h: number;
  r?: number;
  under?: boolean;
}

/**
 * A movable thing (starts in the tray). `turns`: which way it faces matters (a chair) — it can be turned and is
 * scored on it. `tilts` (with `turns`): it can also stand at 45° (斜着放 — a sofa in a corner, a car parked
 * slanting); Turn then goes round in 45° steps. `symmetric` (with `turns`): it looks the same turned halfway
 * round (chopsticks, a book lying down), so it is scored on its direction only (r mod 180). `same`: copies of
 * one thing (两把椅子) share a `same` key — they look alike, so any copy may stand on any of their spots
 * (`arrangeVerdicts` matches them up).
 */
export interface ArrangePiece extends ActivityWord {
  id: string;
  shape: string;
  w: number;
  h: number;
  turns?: boolean;
  tilts?: boolean;
  symmetric?: boolean;
  same?: string;
}

/** Where a piece belongs in a round: its centre, which way it faces, on or under (`under`), and a sentence the guide can say. */
export interface ArrangeTarget {
  piece: string;
  x: number;
  y: number;
  r?: number;
  under?: boolean;
  say: ActivityWord;
}

export interface ArrangeRound {
  title: string;
  targets: ArrangeTarget[];
  /** The position words this round's sentences use (hanzi, each in the spec's `words`). */
  words: string[];
}

/** A placed piece on the arranger's board (board units, whole numbers). */
export interface ArrangePos {
  x: number;
  y: number;
  r: number;
  under: boolean;
}

/**
 * Arrange the room (摆一摆): the GUIDE (b, the tutor) sees a target layout and says in Chinese where
 * things go; the ARRANGER (a, the student) sees the same room empty with the things in a tray and
 * drags them into place. The guide sees his board live; Check scores every piece (near enough to
 * its spot, on / under, facing the right way). Rounds get harder: more things, harder positions.
 * Scenes and the drawing library: ./arrange-scenes.ts; the rules: ./arrange.ts.
 */
export interface ArrangeSpec extends SpecBase {
  kind: 'arrange';
  /** bedroom | desk | kitchen | classroom | market | living_room | dinner | bathroom | park | store | bookcase | street (analytics, the summary). */
  scene: string;
  /** `top`: seen from above (on / under a table differ by `under`); `front`: seen from the front (a shelf, a stall). */
  view: 'top' | 'front';
  /** The board: ARRANGE_BOARD_W (100) units wide, `h` high; `floor` = background colour. */
  room: { h: number; floor: string };
  /** How near (board units, centre to centre) a piece must be to its spot. */
  tolerance: number;
  fixtures: ArrangeFixture[];
  pieces: ArrangePiece[];
  rounds: ArrangeRound[];
  /** "Words for this game": the position words (the guide's glance panel). */
  words: ActivityWord[];
}

// ------------------------------------------------------------------ book by phone (打电话预订)

/** How a booking form field is filled in (and how the caller's card says it). */
export type BookingFieldType = 'day' | 'checkout' | 'time' | 'count' | 'surname' | 'phone' | 'choice' | 'multi';

/** One option of a choice / multi field (a seat, a room type, a dish to order ahead, an allergy…). */
export interface BookingOption extends ActivityWord {
  id: string;
  /** How the caller asks for it on the task card ("想要靠窗的位子"). */
  say: ActivityWord;
  /** What the staff console says about it ("最低消费八百块", "要提前一天订", "一晚四百二"). */
  note?: ActivityWord;
}

/**
 * A field of the staff's booking form. `say` is the caller's card line for it, `{x}` standing for the
 * value (in hanzi / pinyin / English each); `flex_say` adds the second acceptable answer ("{x}也可以");
 * `alt_say` (checkout) says it as a number of nights instead of a date ("住{x}").
 */
export interface BookingField {
  id: string;
  type: BookingFieldType;
  label: ActivityWord;
  say?: ActivityWord;
  flex_say?: ActivityWord;
  alt_say?: ActivityWord;
  /** choice / multi. */
  options?: BookingOption[];
  /** time: the slots ("HH:MM", in order). */
  slots?: string[];
  /** time: the console shows a days × slots availability grid, some cells full. */
  grid?: boolean;
  /** choice: the console tracks which option is taken on which day (seats, rooms). */
  stock?: boolean;
  /** count. */
  min?: number;
  max?: number;
}

/**
 * One phone call (a round): which fields the caller's card asks for and how hard it is. The concrete
 * details (day, time, name, phone…) are dealt per session and round from a seed (`bookingDeal`), so both
 * screens agree and every game is different.
 */
export interface BookingCall {
  title: string;
  title_zh: string;
  /** The form fields this call fills (field ids, in the order the form and the score show them). */
  ask: string[];
  /** The day (check-in) is this many days from "today": [from, to]. */
  days?: [number, number];
  /** checkout: how many nights [from, to]. */
  nights?: [number, number];
  /** count fields: [from, to]. */
  count?: [number, number];
  /** time: the preferred time is one of these (default: every slot). */
  times?: string[];
  /** choice / multi: the options the want is dealt from (default: all). */
  pick?: Record<string, string[]>;
  /** multi: how many options the caller asks for [from, to]. */
  multi?: Record<string, [number, number]>;
  /** Fields with a second acceptable answer (time: the next slot; choice: another option). */
  flex?: string[];
  /** Flexible fields whose FIRST choice is full on the console (a time cell, a seat / room that day). */
  full?: string[];
  /** The card spells the surname by its parts (弓长张), and the surname may be a look-alike (张 / 章). */
  spell?: boolean;
  /** checkout: the card gives the check-out date (else the number of nights). */
  checkout_date?: boolean;
}

/**
 * 📞 Book by phone (打电话预订): the CALLER (a, the student) has a task card — book a table / a room with
 * these details; the STAFF (b, the tutor) has the booking console (calendar with what is full, seats /
 * rooms, dishes to order ahead, a phrasebook) and fills in the form from what they hear, then confirms.
 * The check compares the form with the card, field by field, on both screens. Rules: ./booking.ts.
 */
export interface BookingSpec extends SpecBase {
  kind: 'booking';
  /** restaurant | hotel (analytics, the summary, the console's look). */
  venue: string;
  /** The place being called (fictional). */
  business: ActivityWord;
  /** How many days the console's calendar shows, from "today" (offset 0). */
  window: number;
  fields: BookingField[];
  calls: BookingCall[];
  /** The staff's phrasebook. */
  staff_phrases: ActivityWord[];
  /** Useful sentences for the caller. */
  caller_phrases: ActivityWord[];
}

// ------------------------------------------------------------------ numbers (听数字)

/**
 * 🔢 Numbers (听数字): the READER (b, the tutor) reads numbers aloud, the TYPER (a, the student) types
 * them; a timed race per round. The numbers are dealt per session / round / level. Rules: ./numbers.ts.
 */
export interface NumbersSpec extends SpecBase {
  kind: 'numbers';
  /** Default round length (the starter may pick another). */
  seconds: number;
  /** How many rounds Play again allows before the activity is done. */
  max_rounds: number;
}

/** numbers: one number of the round — its index in the deal, the last thing typed for it, right or not. */
export interface NumbersDone {
  i: number;
  typed: string;
  ok: boolean;
}

// ------------------------------------------------------------------ errands (🚕 打滴滴 · 🏨 酒店入住 / 退房)

/** How an errand form field is filled in: an option, several options, typed digits / a number plate / a surname. */
export type ErrandFieldType = 'choice' | 'multi' | 'digits' | 'plate' | 'surname';

/** An option of a choice / multi field, or a thing in the scenario's data (a colour, a room type, a minibar drink…). */
export interface ErrandOption extends ActivityWord {
  id: string;
  /** Hotel: a room's price a night / a minibar item's price (yuan). */
  price?: number;
  /** How the card says it when it differs from the label (无烟 → "无烟房", 空调 → "房间的空调坏了"). */
  say?: ActivityWord;
}

/** A place a Didi picks you up at (a park, a museum…): its gates / doors on a small map. */
export interface ErrandSpot {
  id: string;
  /** "北门" — the gate / door. */
  name: ActivityWord;
  /** "地铁站A口旁边" — what is next to it. */
  near: ActivityWord;
  /** On the console's map (0–100 each way; the place is the block in the middle). */
  x: number;
  y: number;
  /** A car may stop here (a bus stop / a no-stopping gate may not). */
  stop: boolean;
  /** Why a car can't stop here ("是公交车站"). */
  why?: ActivityWord;
}

export interface ErrandPlace {
  id: string;
  name: ActivityWord;
  spots: ErrandSpot[];
}

/** One task (a round): what kind of call it is — the venue's deal makes the details (`errandDeal`). */
export interface ErrandTask {
  title: string;
  title_zh: string;
  /** didi: arrived | wrong_pin | no_stop · hotel: checkin | requests | problem | checkout | bill. */
  mode: string;
}

/**
 * 🚕 打滴滴 / 🏨 酒店入住·退房 — a real-life errand on the phone / at the desk: the STUDENT (a) has a task card
 * in ENGLISH (💡 peeks at the Chinese; the Chinese is the answer key after the check) and notes what he
 * finds out; the TUTOR (b) has a console in Chinese (the order and the car with a map / the arrivals, the
 * room and the bill) and fills in what the student tells them. Done → both forms checked on both screens.
 * Every task is dealt per session (`errandDeal`). Rules: ./errand.ts; data: ./errand-scenarios.ts.
 */
export interface ErrandSpec extends SpecBase {
  kind: 'errand';
  /** didi | hotel (the deal, analytics, the summary). */
  venue: string;
  /** The business (fictional): 滴滴打车 / 江边酒店. */
  business: ActivityWord;
  /** The student's card title, ENGLISH first ("Your Didi is here — the driver is calling"). */
  card_title: ActivityWord;
  /** The console's title (Chinese first). */
  console_title: ActivityWord;
  /** The role badges ("You're the passenger" / "You're the driver"). */
  badges: { a: string; b: string };
  tasks: ErrandTask[];
  /** The tutor's phrasebook (Chinese first). */
  staff_phrases: ActivityWord[];
  /** Useful sentences for the student (English first; the Chinese behind 💡). */
  caller_phrases: ActivityWord[];
  // ---- didi
  pickups?: ErrandPlace[];
  destinations?: ErrandOption[];
  colours?: ErrandOption[];
  cars?: ErrandOption[];
  /** Number-plate provinces (沪 Hù …). */
  provinces?: ErrandOption[];
  // ---- hotel
  room_types?: ErrandOption[];
  requests?: ErrandOption[];
  minibar?: ErrandOption[];
  problems?: ErrandOption[];
}

// ------------------------------------------------------------------ haggling at a market (讨价还价)

/** 💰 haggle: a way to get the price down — the buyer's card says it in English, the Chinese is the answer key. */
export interface HaggleTactic {
  id: string;
  emoji: string;
  /** What to do, in English ("Say it's too expensive and ask for it cheaper"). */
  english: string;
  /** A little more on how (English). */
  hint: string;
  /** How to say it (the 💡 peek and the answer key). */
  say: ActivityWord[];
}

/** 💰 haggle: one thing to buy (a round). Prices are whole yuan; the price on the board is the TOTAL for `item`. */
export interface HaggleGood {
  emoji: string;
  /** What is bought, with its measure word / how many (一件T恤, 两把扇子). */
  item: ActivityWord;
  /** The buyer's card: what they want (English; the Chinese is the 💡 peek). */
  want: ActivityWord;
  /** The vendor's opening price. */
  list: number;
  /** The vendor's secret lowest price ("不能再低了"). */
  floor: number;
  /** The buyer's aim: this or less is a good deal. */
  target: number;
  /** The buyer's walk-away price: never pay more. */
  limit: number;
  /** The tactic the buyer's card asks for this round (a `HaggleTactic` id). */
  tactic: string;
  /** Vendor console: what makes you drop and how far (Chinese, English gloss). */
  drops: ActivityWord[];
  /** Vendor console: things to say back for this thing (Chinese). */
  lines: ActivityWord[];
}

/**
 * 💰 Haggling at a market (讨价还价, also 讲价): the BUYER (a, the student) has an English card — the thing,
 * an aim and a walk-away price, a tactic to use; the VENDOR (b, the tutor) has a Chinese console — the opening
 * price, the secret lowest price, what makes them drop, counter-offer lines. Both see one live price board
 * (offers typed as numbers). A round ends on a deal (either accepts the other's last offer) or the buyer
 * walking away; the score is how close the deal came to the vendor's floor. Rules: ./haggle.ts.
 */
export interface HaggleSpec extends SpecBase {
  kind: 'haggle';
  /** The market (夜市 night market…). */
  market: ActivityWord;
  goods: HaggleGood[];
  tactics: HaggleTactic[];
  /** Useful sentences for the buyer (the answer key's common part). */
  buyer_phrases: ActivityWord[];
  /** The vendor's phrasebook. */
  vendor_phrases: ActivityWord[];
}

/** haggle: one offer on the price board — who (role) and how much (whole yuan). */
export interface HaggleOffer {
  by: ActivityRole;
  price: number;
}

// ------------------------------------------------------------------ fighting to pay the bill (抢着买单)

/** Who paid in the end: the guest (a, the student), the friend (b, the tutor), or split (AA). */
export type BillPayer = 'a' | 'b' | 'aa';

/** 🧾 bill: a strategy or gesture to win (or lose gracefully) the fight for the bill. */
export interface BillStrategy {
  id: string;
  emoji: string;
  /** What to do, in English ("Insist firmly that it's your treat"). */
  english: string;
  /** A gesture to go with it (English); '' = none. */
  gesture: string;
  /** How to say it in Chinese (the 💡 peek, the friend's tick list, the answer key) — the first is the main line. */
  say: ActivityWord[];
}

/** 🧾 bill: one social situation (a round). */
export interface BillSituation {
  emoji: string;
  /** 和同事吃饭 / Dinner with a colleague. */
  title: ActivityWord;
  /** The guest's card: where you are, who with (English; the Chinese is the peek). */
  scene: ActivityWord;
  /** How it should end (the guest's goal). */
  goal: BillPayer;
  /** The goal as the guest's card says it ("Make sure YOU pay — it's your treat"). */
  goal_say: ActivityWord;
  /** The strategies on the guest's card (3–4 ids of the spec's `strategies`). */
  strategies: string[];
  /** The friend's console: who they are and their stance (Chinese, English gloss). */
  stance: ActivityWord;
  /** The friend's console: what they can say (Chinese). */
  lines: ActivityWord[];
  /** The bill (¥), for the story. */
  amount: number;
}

/**
 * 🧾 Fighting to pay the bill (抢着买单): the GUEST (a, the student) has 3–4 strategies / gestures in English, each
 * with a 💡 Chinese peek; the FRIEND (b, the tutor) plays the other diner with a stance in Chinese, ticks every
 * strategy the guest pulled off in Chinese, and ends the round with who paid. Rounds are situations (a colleague,
 * a friend's parents, a date…). Every round's end and the summary show the Chinese of each strategy. Rules: ./bill.ts.
 */
export interface BillSpec extends SpecBase {
  kind: 'bill';
  strategies: BillStrategy[];
  situations: BillSituation[];
  /** Useful sentences for the guest. */
  guest_phrases: ActivityWord[];
  /** The friend's phrasebook. */
  host_phrases: ActivityWord[];
}

// ------------------------------------------------------------------ scenario games (生活场景 · 旅游场景)

export interface ScenarioOption extends ActivityWord {
  /** [a-z0-9_]{1,30} */
  id: string;
}

export interface ScenarioLine extends ActivityWord {
  /** One emoji, optional. */
  icon?: string;
}

export type ScenarioFieldType = 'choice' | 'multi' | 'number' | 'time';

export interface ScenarioField {
  /** [a-z0-9_]{1,30}, unique within the round. */
  id: string;
  /** Whose form: 'a' = the STUDENT writes down what the tutor told him; 'b' = the TUTOR notes what the student told her. */
  by: 'a' | 'b';
  /** The question, e.g. {hanzi:'一共多少钱？', pinyin:'Yígòng duōshao qián?', english:'How much altogether?'} */
  label: ActivityWord;
  type: ScenarioFieldType;
  /** choice / multi: 3–6 options INCLUDING plausible distractors (every answer id must be here). */
  options?: ScenarioOption[];
  /**
   * choice: one option id. multi: option ids, order-free, ALL must be picked and nothing else.
   * number: a decimal string ('38', '12.5', '2946'), compared numerically (use `digits` for a phone tail).
   * time: 'HH:MM' 24h ('15:30').
   */
  answer: string | string[];
  /** number: the unit, shown beside the input, e.g. {hanzi:'元', pinyin:'yuán', english:'yuan'}. */
  unit?: ActivityWord;
  /** number: true = compare as a digit STRING (phone tails, room numbers with a leading 0, ticket codes). */
  digits?: boolean;
}

export interface ScenarioRound {
  /** 'r1', 'r2', … unique within the spec. */
  id: string;
  /** Short name of this variant, e.g. {hanzi:'两杯奶茶', pinyin:'liǎng bēi nǎichá', english:'Two milk teas'} */
  title: ActivityWord;
  /** The STUDENT's secret card: what he knows / wants. 2–6 lines. */
  card: ScenarioLine[];
  /** The TUTOR's secret console: what she knows. 2–8 lines. */
  console: ScenarioLine[];
  /** 2–6 fields in total; at least one by 'a' AND at least one by 'b'. */
  fields: ScenarioField[];
}

/**
 * 🎬 A scenario game (docs/VIDEO_CALLS.md "In-call activities → Scenario games"): one everyday-life or travel
 * situation as an information gap. The STUDENT (a) has a secret card (a task, in English by default) and notes
 * what the tutor tells him; the TUTOR (b) has a secret console (Chinese) and notes what the student tells her.
 * ✓ Check marks every field on both screens. Every round is DATA; ./scenario.ts deals and scores it.
 */
export interface ScenarioSpec extends SpecBase {
  kind: 'scenario';
  /** One emoji for the picker. */
  emoji: string;
  category: GameCategory;
  /** 1–14, only for category 'travel'. */
  travel_step?: number;
  /** a = the student, b = the tutor (tutor_role is always 'b'). Shown as badges. */
  roles: { a: ActivityWord; b: ActivityWord };
  /** One line each: the situation as that side sees it. */
  setup: { a: ActivityWord; b: ActivityWord };
  /** 4–8 useful sentences per side (a = what the student might say, b = what the tutor might say). */
  phrases: { a: ActivityWord[]; b: ActivityWord[] };
  /** 4–6 variants; each round of play deals one (seeded), never repeating within a session until all are used. */
  rounds: ScenarioRound[];
}

// ------------------------------------------------------------------ 👉 show me (指一指)

/** 👉 showme: one level of prompts (a round) — colours & shapes, then positions, then relative clauses. */
export interface ShowMeLevel {
  /** 颜色和形状 / Colours & shapes. */
  title: ActivityWord;
  /** 4–10 things to find / do, said in Chinese by the caller ("找一个红色的东西。"). */
  prompts: ActivityWord[];
}

/**
 * 👉 Show me (指一指): the CALLER (b, the tutor) has a card of things to find or do and reads each one out in
 * Chinese; the DOER (a, the student) sees nothing but a big "Listen" screen and does it — in the real room
 * (in person) or on camera (in a call). The caller judges each prompt ✓ / ✗ against a clock; a round is a level.
 * Rules: ./showme.ts; packs: ./showme-packs.ts.
 */
export interface ShowMeSpec extends SpecBase {
  kind: 'showme';
  emoji: string;
  /** How long a level's clock runs (seconds). */
  seconds: number;
  levels: ShowMeLevel[];
  /** What the caller can say (再说一遍 · 对了！· 不对，再试试). */
  caller_phrases: ActivityWord[];
}

// ------------------------------------------------------------------ ❓ twenty questions (猜猜我是谁)

/** ❓ twenty: what kind of thing a secret is (the guesser is told). */
export type TwentyGroup = 'person' | 'animal' | 'thing' | 'place';

/** ❓ twenty: one secret (a round). */
export interface TwentySecret extends ActivityWord {
  /** [a-z0-9_]{1,30} */
  id: string;
  emoji: string;
  group: TwentyGroup;
  /** Other hanzi a typed guess may be (猫咪 for 猫). */
  also?: string[];
  /** 2–4 facts the answerer can lean on (它是黑白的。). */
  facts: ActivityWord[];
}

/**
 * ❓ Twenty questions (猜猜我是谁): the ANSWERER (b, the tutor) has a secret — a person, an animal, a thing or a
 * place; the GUESSER (a, the student) asks yes / no questions aloud in Chinese and the answerer taps 是 / 不是 /
 * 不一定 (at most `max_questions`). The guesser may type a guess (a wrong one costs a question); the answerer taps
 * ✓ when a spoken guess is right. Stars by how few questions it took. Rules: ./twenty.ts; packs: ./twenty-packs.ts.
 */
export interface TwentySpec extends SpecBase {
  kind: 'twenty';
  emoji: string;
  /** The rounds, played in a seeded order per session. */
  secrets: TwentySecret[];
  /** The guesser's question helper (它是…吗？它能…吗？它比…大吗？). */
  patterns: ActivityWord[];
  max_questions: number;
}

// ------------------------------------------------------------------ 🛒 shopkeeper (卖东西)

/** 🛒 shop: one line of the buyer's shopping list ("something to drink"). */
export interface ShopWant extends ActivityWord {
  emoji: string;
}

/** 🛒 shop: one shopping trip (a round). */
export interface ShopList {
  /** 买文具 / Buying stationery. */
  title: ActivityWord;
  /** 2–4 things to buy — kinds of things, so the seller can price whatever is on the table. */
  wants: ShopWant[];
  /** Whole yuan to spend at most. */
  budget: number;
  /** The haggle aim: this many percent off the seller's first prices overall for ★★★ (half of it for ★★). */
  aim_pct: number;
  /** The seller's console: price ideas for things like these (Chinese, English gloss). */
  tips: ActivityWord[];
}

/**
 * 🛒 Shopkeeper (卖东西): the SELLER (b, the tutor; in person the guest) prices real objects on the table / around them —
 * types each name in Chinese and a price on a shared board; the BUYER (a, the student) has a shopping list (kinds of
 * things), a budget and a haggle aim, and buys at the price or counters; each bought thing is put against a line of the
 * list. ✓ Done shopping scores it: everything bought within budget, and how much was haggled off. Rules: ./shop.ts.
 */
export interface ShopSpec extends SpecBase {
  kind: 'shop';
  emoji: string;
  lists: ShopList[];
  /** Useful sentences for the buyer (这个多少钱？便宜一点儿吧。…). */
  buyer_phrases: ActivityWord[];
  /** The seller's phrasebook. */
  vendor_phrases: ActivityWord[];
}

/** 🛒 shop: one thing on the price board. */
export interface ShopItem {
  /** `i1`, `i2`… in the order they were put up. */
  id: string;
  /** What the seller typed (1–12 characters, at least one hanzi). */
  name: string;
  /** Every price on it, oldest first: the seller's first is the opening price. */
  offers: HaggleOffer[];
  /** The price it was bought at (null = not bought). */
  sold: number | null;
  /** Which line of the list it is for (index into `wants`; null = not put against one). */
  want: number | null;
}

// ------------------------------------------------------------------ ✏️ draw what I say (我说你画)

/** ✏️ draw: where a thing is in the picture — a 3 × 3 grid. */
export type DrawWhere = 'top_left' | 'top' | 'top_right' | 'left' | 'middle' | 'right' | 'bottom_left' | 'bottom' | 'bottom_right';
/** ✏️ draw: a plain shape (drawn as SVG, coloured) instead of an emoji. */
export type DrawShape = 'circle' | 'square' | 'triangle' | 'star' | 'heart';

/** ✏️ draw: one thing in a scene (1–5 of them, at one place). */
export interface DrawThing {
  /** [a-z0-9_]{1,30}, unique in the scene. */
  id: string;
  /** What it is (猫 / 苹果 / 圆). */
  word: ActivityWord;
  /** An emoji, or a `shape` (then `colour` says which colour it is). */
  emoji?: string;
  shape?: DrawShape;
  /** A `DRAW_COLOURS` id; only with a shape (an emoji has its own colour). */
  colour?: string;
  count: number;
  where: DrawWhere;
  /** The sentence that says it (桌子上有三个苹果。) — the answer key. */
  say: ActivityWord;
}

/** ✏️ draw: one scene to describe (a round). */
export interface DrawScene {
  title: ActivityWord;
  /** What the picture stands on: a table top, grass, a wall, or nothing. */
  ground: 'table' | 'grass' | 'wall' | 'none';
  things: DrawThing[];
}

/**
 * ✏️ Draw what I say (我说你画): the DESCRIBER (a, the student) sees a simple scene (emoji / shapes at places, counts,
 * colours) and describes it in Chinese; the DRAWER (b, the tutor; in person the guest) draws it on a shared canvas on
 * their phone (a few colours, undo, clear). Reveal shows the scene and the drawing side by side; the describer ticks
 * what came out right from a checklist made from the scene (what, how many, where, which colour). Rules: ./draw.ts.
 */
export interface DrawSpec extends SpecBase {
  kind: 'draw';
  emoji: string;
  scenes: DrawScene[];
  /** Useful sentences for the describer (在左边有… / 上面有…). */
  describer_phrases: ActivityWord[];
}

/** ✏️ draw: one stroke on the canvas — a palette colour and its points (x, y pairs; 0–1000 × 0–750, whole numbers). */
export interface DrawStroke {
  c: number;
  p: number[];
}

// ------------------------------------------------------------------ 📍 let's meet (约个时间见面)

/** 📍 meet: a meeting spot at a place (电影院门口). `id` is unique across the spec. */
export interface MeetSpot extends ActivityWord {
  id: string;
}

/** 📍 meet: a place the friend knows (星光电影院), with where you can meet there. */
export interface MeetPlace extends ActivityWord {
  id: string;
  emoji: string;
  spots: MeetSpot[];
}

/** 📍 meet: the part of the day a plan's "都可以" covers (上午 09:00–12:00, 下午 13:00–18:00, 晚上 18:00–21:00). */
export type MeetPeriod = 'morning' | 'afternoon' | 'evening';

/** 📍 meet: something to do together (看电影). */
export interface MeetPlan extends ActivityWord {
  id: string;
  emoji: string;
  /** The places it can be done at (place ids, 1+). */
  places: string[];
  /** The times it suits ("HH:MM", on the quarter hour, 08:00–21:45): the card's first choice is one of them. */
  times: string[];
  /** The part of the day a "下午都可以" card means for this plan. */
  period: MeetPeriod;
}

/** 📍 meet: something the friend should bring (伞), and why (天气预报说会下雨). */
export interface MeetThing extends ActivityWord {
  id: string;
  emoji: string;
  why: ActivityWord;
  /** The plans it fits (plan ids); none = any plan. */
  plans?: string[];
}

/**
 * 📍 meet: how a card's day and time are put (`meetDeal`):
 * - `plain` — one day, one time;
 * - `two_times` — "两点或者三点" (either; with clashes on, one of them may be busy);
 * - `range` — "下午都可以" (any free time in the plan's part of the day; with clashes on, part of it is busy);
 * - `day_clash` — "星期六不行的话，星期天也可以": the first day is busy at that time;
 * - `time_clash` — "三点不行的话，五点也可以": the first time is busy that day;
 * - `weekend` — "这个周末，星期六或者星期天都行" (relative days only; with clashes on, one of them may be busy).
 */
export type MeetPattern = 'plain' | 'two_times' | 'range' | 'day_clash' | 'time_clash' | 'weekend';

/** 📍 meet: one level (a round), easy → hard. */
export interface MeetLevel {
  title: ActivityWord;
  /** `week`: the diary is this week (today + 6) and the card says 明天 / 星期六; `relative`: the diary runs to next
   *  Sunday and the card says 明天 / 后天 / 这个星期五 / 下个星期三 / 这个周末. */
  days: 'week' | 'relative';
  /** Ask for the meeting spot (门口 / 里面 / 地铁站A出口). */
  spot: boolean;
  /** Ask the friend to bring something: never (the default), on about half the deals, or always. */
  bring: 'never' | 'sometimes' | 'always';
  /** Busy slots in the friend's diary may clash with the card's first choice (day_clash / time_clash need it). */
  clash: boolean;
  /** The card patterns this level deals from (repeats weight them). */
  patterns: MeetPattern[];
}

/**
 * 📍 Let's meet (约个时间见面): the INVITER (a, the student) has a plan card — what to do, which day, what time, where,
 * the exact meeting spot (and at some levels something to bring); the FRIEND (b, the tutor; in person the guest) has a
 * diary for the week with busy slots that can clash with the first suggestion, and the places they know with their
 * meeting spots, and writes the plan down. ✓ Confirm checks it field by field. Rules: ./meet.ts; data: ./meet-scenarios.ts.
 */
export interface MeetSpec extends SpecBase {
  kind: 'meet';
  emoji: string;
  plans: MeetPlan[];
  places: MeetPlace[];
  things: MeetThing[];
  /** What the friend's diary is busy with (上课 / 加班 / 看牙医…). */
  busy: ActivityWord[];
  levels: MeetLevel[];
  /** Useful sentences for the inviter (你什么时候有空？…). */
  inviter_phrases: ActivityWord[];
  /** The friend's phrasebook (那天我有事 / 改到…吧 / 不见不散…). */
  friend_phrases: ActivityWord[];
}

// ------------------------------------------------------------------ 🗺️ China map (中国地图)

/**
 * 🗺️ China map (中国地图): the solo geography game played together — the NAMER (a, the student) names provinces,
 * a province's cities or a place's basics; the GUIDE (b, the tutor) highlights places and picks clues only she can
 * see the options of. Each round starts with a pick. Rules: ./geography.ts.
 */
export interface GeographySpec extends SpecBase {
  kind: 'geography';
  emoji: string;
  /** Rounds a session may play. */
  max_rounds: number;
}

export type ActivitySpec = DescribeSpec | InfoGapSpec | RoleplaySpec | BuildSpec | QuizSpec | DictationSpec | ReviewSpec | ArrangeSpec | DirectionsSpec | BookingSpec | NumbersSpec | ErrandSpec | HaggleSpec | BillSpec | ScenarioSpec | ShowMeSpec | TwentySpec | ShopSpec | DrawSpec | MeetSpec | MahjongSpec | GeographySpec;

/**
 * `ready`: the round is set up, the asker hasn't pushed it yet (quiz, dictation);
 * `play`: being played; `reveal`: answer shown, waiting for Next; `done`: finished, summary on screen.
 */
export type ActivityPhase = 'ready' | 'play' | 'reveal' | 'done';

/** One finished round. `correct` null = not scored (a dialogue line, a skipped round). */
export interface ActivityRoundResult {
  round: number;
  correct: boolean | null;
  /** What was answered (a guess, the typed text, the built sentence). */
  answer?: string;
  /** info_gap: one line per blank cell ("星期六 上午 · 小红: wrote 看电影 ✓"). */
  detail?: string[];
  skipped?: boolean;
  /** Who gave the answer (user id): the guesser who picked, the writer, the speaker. */
  by?: string;
  /** arrange: pieces in the right place / pieces in the round. */
  items_right?: number;
  items_total?: number;
  /** scenario: the id of the `ScenarioRound` this round dealt (the deal never repeats one until all are used). */
  variant?: string;
}

/** The current round's working state, per kind (only the fields the kind uses). */
export interface ActivityRoundData {
  /** 🀄 Mahjong: the public side (lobby, scores, hand lines) — never a tile of anyone's hand (shared/mahjong/call.ts). */
  mahjong?: MahjongPublic;
  /** describe: the four options shown (hanzi, shuffled). */
  options?: string[];
  /** describe: the hanzi B picked; quiz: the option index B picked, as a string ("0".."3"). */
  pick?: string | null;
  /** describe / quiz: who picked (user id) — the reveal names this person, never "the guesser" by role. */
  pick_by?: string | null;
  /** build: the tile order shown in the pool (indices into the item's tiles). */
  pool?: number[];
  /** build: the tiles placed so far, in order (indices). */
  placed?: number[];
  /** build: who has said the sentence aloud (user ids). */
  said?: string[];
  /** dictation: what the writer has typed so far / submitted. */
  draft?: string;
  submitted?: boolean;
  /** quiz / dictation: the asker's mark (null = not marked; auto-marked on reveal). */
  mark?: boolean | null;
  /** quiz / dictation: bumped every time the asker plays the audio — clients play when it goes up. */
  play?: number;
  /** info_gap: the filled cells, "row:col" → value. */
  answers?: Record<string, string>;
  /** review: which clip the last `play` bump is for. */
  clip?: 'recording' | 'reference' | null;
  /** directions: which place (index into spec.places) this round is. */
  spot?: number;
  /** directions: how many times the walker pressed 🆘 "I'm lost" this round (the guide's map pings on a rise). */
  lost?: number;
  /** directions: when the round started / how long it took (room time, ms). */
  round_at?: number;
  found_ms?: number | null;
  /** arrange: the arranger's board, piece id → where it is (a piece not in it is still in the tray). */
  board?: Record<string, ArrangePos>;
  /** arrange: after Check, the pieces not in the right place; booking: after Confirm, the fields not right. */
  wrong?: string[];
  /** booking: the staff's form so far, field id → value (see `bookingSetValue`); meet: the friend's (`meetSetValue`); errand: BOTH forms (each field has its role). */
  form?: Record<string, string>;
  /** booking / numbers / errand: which deal of details / numbers this round plays (a swap / restart deals fresh ones). */
  deal?: number;
  /** numbers: the level (`NumbersLevel`), the round length (s), when the round ends (room time, ms). */
  level?: string;
  secs?: number;
  ends_at?: number;
  /** numbers: the index of the number on screen; the numbers done this round; wrong tries on the one on screen. */
  seq?: number;
  nums?: NumbersDone[];
  attempts?: string[];
  /** haggle: the price board — every offer so far, oldest first (the last of each side is its live one). */
  offers?: HaggleOffer[];
  /** bill: the strategies the friend ticked as pulled off in Chinese (ids, in the situation's order). */
  used?: string[];
  /** showme: the caller's ✓ / ✗ for each prompt so far (in order; `seq` = the prompt on screen). */
  marks?: boolean[];
  /** twenty: the answerer's replies so far, oldest first. */
  replies?: TwentyReply[];
  /** twenty: the guesser's typed guesses that were wrong (each cost a question). */
  guesses?: string[];
  /** shop: the price board — everything the seller put up, in order. */
  items?: ShopItem[];
  /** draw: the drawer's strokes, in order. */
  strokes?: DrawStroke[];
  /** draw: the checklist items the describer ticked as right (after the reveal). */
  ticks?: string[];
  /** geography: the round being played (the namer's socket gets `geoCallViewFor`'s view of it). */
  geo?: GeoCallData;
}

/** ❓ twenty: what the answerer taps. */
export type TwentyReply = 'yes' | 'no' | 'maybe';

export interface ActivitySession {
  /** One per start (uuid); actions carry it so a stale action for an old session is ignored. */
  session_id: string;
  spec: ActivitySpec;
  /** user id per role (the same id twice in a solo call). */
  roles: { a: string; b: string };
  /** Who controls the session (the tutor, else the starter). */
  host: string;
  /** user id → display name. */
  names: Record<string, string>;
  /** 0-based index of the current round (item / question / line). */
  round: number;
  phase: ActivityPhase;
  data: ActivityRoundData;
  results: ActivityRoundResult[];
  started_at: number;
  updated_at: number;
  /** Bumped on every applied action — a client ignores a session older than the one it has. */
  v: number;
  /** 🇨🇳 Chinese only (the starter's games-menu switch): English heard during a round costs that round a star. */
  chinese_only?: boolean;
  /** 🇬🇧 English heard during the game (englishCheck.ts), oldest first. Only while `chinese_only`. */
  english?: GameEnglishFlag[];
}

/** One English stretch someone said during a round (their own device heard it on their own mic). */
export interface GameEnglishFlag {
  /** `en<v>` — unique in the session. */
  id: string;
  /** The round being played when it was heard. */
  round: number;
  /** Who said it (user id). */
  by: string;
  /** What was heard (≤ MAX_ENGLISH_TEXT characters) — shown to the two people in the call, kept with the lesson. */
  text: string;
  /** Counted words. */
  words: number;
  at: number;
  /** "That wasn't English": who dismissed it (the star comes back). */
  dismissed_by?: string | null;
}

/** Actions a client sends (`activity_action`). Which role may send which is checked by the engine. */
export type ActivityAction =
  // Host controls (any kind)
  | { type: 'next' }
  | { type: 'skip' }
  | { type: 'reset_round' }
  | { type: 'swap_roles' }
  | { type: 'restart' }
  | { type: 'finish' }
  // describe / quiz (the answerer)
  | { type: 'pick'; option: string }
  // quiz / dictation (the asker)
  | { type: 'ask' }
  | { type: 'play_audio' }
  | { type: 'reveal' }
  | { type: 'mark'; correct: boolean }
  // dictation (the writer)
  | { type: 'draft'; text: string }
  | { type: 'submit' }
  // build (either person)
  | { type: 'place'; tile: number }
  | { type: 'unplace'; tile: number }
  | { type: 'clear_tiles' }
  | { type: 'said' }
  // info_gap (the person who can't see the cell)
  | { type: 'fill'; cell: string; value: string | null }
  // roleplay (the speaker of the line, or the host)
  | { type: 'line_done' }
  | { type: 'line_back' }
  // review (select / play: either person; review_mark: the host = the tutor)
  | { type: 'select'; index: number }
  | { type: 'play_clip'; clip: 'recording' | 'reference' }
  | { type: 'review_mark'; status: 'listened' | 'needs_work'; comment?: string | null }
  // arrange (the arranger): put a piece at x / y (board units), facing r, on (default) or under what is there; back to the tray.
  // Check = `reveal` (either person).
  | { type: 'arrange_move'; item: string; x: number; y: number; r?: number; under?: boolean }
  | { type: 'arrange_remove'; item: string }
  // directions (arrive: either player — the walker's game sends it, the guide can confirm; lost: the walker)
  | { type: 'arrive' }
  | { type: 'lost' }
  // booking (the staff): fill in one field of the form ('' clears it). Confirm = `reveal`.
  // booking_set: a field of the form — 📞 Book by phone (the staff) and 📍 Let's meet (the friend) share it.
  | { type: 'booking_set'; field: string; value: string }
  // numbers: pick the level / start the clock (either player, while ready); the typer answers; the
  // reader skips; anyone ends the round once the room clock has run out.
  | { type: 'numbers_level'; level: string }
  | { type: 'numbers_go'; seconds?: number | null }
  | { type: 'numbers_answer'; value: string }
  | { type: 'numbers_skip' }
  | { type: 'numbers_end' }
  // errand: fill in one field of MY form ('' clears it; the field's role must be mine). Done = `reveal` (either player).
  | { type: 'errand_set'; field: string; value: string }
  // haggle: an offer on the board made as `side` (the role it is made as — a solo call holds both); accept the
  // other side's last offer (a deal, either player); walk away (the buyer, or the host — no deal).
  | { type: 'haggle_offer'; side: ActivityRole; price: number }
  | { type: 'haggle_deal' }
  | { type: 'haggle_walk' }
  // bill (the friend, or the host): tick / untick a strategy the guest pulled off in Chinese; end the round with who paid.
  | { type: 'bill_tick'; strategy: string; on: boolean }
  | { type: 'bill_end'; payer: BillPayer }
  // scenario: set one field of MY form ('' clears it; the field's `by` must be my role). Check = `reveal` (either player).
  | { type: 'scenario_set'; field: string; value: string }
  // showme: start the level's clock (the caller or the host, while ready); the caller marks the prompt on screen;
  // either player stops the level (the clock ran out, or they're done).
  | { type: 'showme_go' }
  | { type: 'showme_mark'; ok: boolean }
  | { type: 'showme_end' }
  // twenty: the answerer replies / takes the last reply back / says a spoken guess was right; the guesser types a
  // guess or gives up.
  | { type: 'twenty_reply'; reply: TwentyReply }
  | { type: 'twenty_undo' }
  | { type: 'twenty_got' }
  | { type: 'twenty_guess'; text: string }
  | { type: 'twenty_give_up' }
  // shop: the seller puts a thing up (name + opening price) or takes an unsold one down; either side names a price on a
  // thing (as `side`); either accepts the other side's last price on it (bought); the buyer puts a bought thing against
  // a line of the list (-1 = none). ✓ Done shopping = `reveal` (either player).
  | { type: 'shop_item'; name: string; price: number }
  | { type: 'shop_remove'; item: string }
  | { type: 'shop_offer'; item: string; side: ActivityRole; price: number }
  | { type: 'shop_deal'; item: string }
  | { type: 'shop_assign'; item: string; want: number }
  // draw: the drawer adds a stroke / takes the last back / clears the canvas; Done = `reveal` (either player); the
  // describer ticks what came out right.
  | { type: 'draw_stroke'; c: number; p: number[] }
  | { type: 'draw_undo' }
  | { type: 'draw_clear' }
  | { type: 'draw_tick'; item: string; on: boolean }
  // 🇬🇧 the English check (either player, while a round is played, Chinese only on): English my mic heard; and
  // "That wasn't English" (either player, any time) on a flag.
  // geography: either player picks the round (while ready), answers, says facts (with their check) or ends it; the
  // guide highlights a place (the next / another / the one tapped), shows a clue, marks a claim by hand.
  | { type: 'geo_pick'; mode: GeoCallMode; scope: string }
  | { type: 'geo_answer'; text: string }
  | { type: 'geo_hint'; another?: boolean; id?: string | null }
  | { type: 'geo_clue'; key: string }
  | { type: 'geo_check'; text: string; claims: unknown[] }
  | { type: 'geo_mark'; check: number; claim: number; mark: 'accurate' | 'inaccurate' | null }
  | { type: 'geo_end' }
  | { type: 'english'; text: string; words: number }
  | { type: 'english_dismiss'; id: string };

/** What an activity left behind: kept with the lesson (review page, homework agent). */
export interface ActivitySummary {
  activity_id: string;
  kind: ActivityKind;
  title: string;
  /** Rounds played (not skipped) / of them scored and right. */
  played: number;
  scored: number;
  correct: number;
  total_rounds: number;
  finished: boolean;
  /** Who held which role: "a: Minghui (Describer)". */
  roles: string[];
  /** One readable line per round, e.g. "苹果 (píngguǒ) — picked 香蕉 ✗". */
  lines: string[];
  /** arrange: the scene, rounds checked, pieces right / placed in all of them, the position words those rounds used. */
  arrange?: { scene: string; rounds: number; items_right: number; items_total: number; words: string[] };
  /** booking: the venue, calls confirmed, fields right / checked in them, the fields that went wrong (hanzi labels). */
  booking?: { venue: string; calls: number; fields_right: number; fields_total: number; missed: string[] };
  /** numbers: the level(s) played, rounds, numbers right / tried, the missed ones ("2,005 两千零五 — typed 2,500 ✗"). */
  numbers?: { level: string; rounds: number; tried: number; right: number; missed: string[] };
  /** errand: the venue, tasks checked, fields right / checked in them, the fields that went wrong (hanzi labels). */
  errand?: { venue: string; tasks: number; fields_right: number; fields_total: number; missed: string[] };
  /** haggle: the market, things haggled for, deals made, deals at or under the aim, walk-aways, the average % of the way to the vendor's floor over the deals. */
  haggle?: { market: string; rounds: number; deals: number; on_target: number; walked: number; avg_pct: number };
  /** bill: situations played, how many ended the way the guest wanted, strategies pulled off / offered, the Chinese of the ones pulled off. */
  bill?: { rounds: number; won: number; used: number; total: number; phrases: string[] };
  /** scenario: the game's category, rounds checked, fields right / checked, stars over them (0–3 per round), the fields that went wrong (hanzi labels). */
  scenario?: { category: string; rounds: number; fields_right: number; fields_total: number; stars: number; missed: string[] };
  /** showme: levels played, prompts done right / tried (every prompt of a played level), the prompts missed (hanzi). */
  showme?: { rounds: number; right: number; total: number; missed: string[] };
  /** twenty: secrets played, guessed, questions asked over the guessed ones, the secrets (hanzi, ✓ / ✗). */
  twenty?: { rounds: number; won: number; questions: number; secrets: string[] };
  /** shop: trips done, trips with everything bought within budget, the average % haggled off the first prices. */
  shop?: { rounds: number; done: number; avg_off: number };
  /** draw: scenes drawn, checklist items ticked right / in them, the items missed (hanzi). */
  draw?: { rounds: number; right: number; total: number; missed: string[] };
  /** meet: levels confirmed, fields right / checked in them, diary clashes dealt / sorted out (day + time right), the fields that went wrong (hanzi labels). */
  meet?: { rounds: number; fields_right: number; fields_total: number; clashes: number; clashes_solved: number; missed: string[] };
  /** 🇬🇧 Chinese only: English flags kept / dismissed, the stars they cost, one line per kept flag ("Round 2 · Jerome: “what does that mean”"). */
  english?: { flags: number; dismissed: number; stars_lost: number; lines: string[] };
}

/** Limits. */
export const MAX_DRAFT_CHARS = 120;
export const MAX_REVIEW_COMMENT_CHARS = 2000;
/** 🇬🇧 At most this many English flags a session (more are refused — the round has lost its star anyway). */
export const MAX_ENGLISH_FLAGS = 30;
/** The id the clients start the Review activity with (`activity_start { activity_id: REVIEW_ACTIVITY_ID }`). */
export const REVIEW_ACTIVITY_ID = 'review-together';
