import Anthropic from '@anthropic-ai/sdk';
import { Env, VocabularyItem, GeneratedStory, DifficultyLevel } from '../types';
import { storeAudio } from './audio';
import { GEMINI_IMAGE_MODELS, geminiGenerateContent } from './gemini';
import { READER_STANDARD, readerPageWarnings } from '@shared/reader/standard';
import type { StoryWordMode } from './story-words';

/**
 * The system prompt. "known" is the original text word for word (snapshot-tested: every account with enough
 * learned words gets exactly the story request it always had); "level" replaces only what is about vocabulary.
 */
function storySystemPrompt(words: StoryWordMode): string {
  const level = words === 'level';
  const task = level
    ? `Your task is to create an engaging, culturally relevant story written in common, everyday words of the learner's level. The app knows too few words this learner has learned for a story made of known words alone, so they will meet new words here. The story should be appropriate for the specified difficulty level and interesting to adult readers.`
    : 'Your task is to create an engaging, culturally relevant story that uses ONLY the vocabulary words provided by the user. The story should be appropriate for the specified difficulty level and interesting to adult readers.';
  const wordRules = level
    ? `1. Write with common, everyday words of the learner's level (the user message says which). A word above that level appears only when the learner's request or the story needs it.
2. The words the learner already knows are listed when there are any. Prefer them where they fit; never bend the story to fit them in.
3. New words stick by coming back: keep the number of different words small, and use each important new word again on later pages. The story should still feel natural.`
    : `1. You MUST use ONLY the vocabulary words provided. Do not introduce any new vocabulary.
2. You may use common grammatical particles and conjunctions (的, 了, 吗, 吧, 和, 但是, 因为, 所以, etc.)
3. The story should feel natural despite the vocabulary constraint.`;
  return `You are an expert Chinese language author creating graded reading stories for adult language learners.

${task}

CRITICAL RULES:
${wordRules}
4. Create 6-10 SHORT pages. A page is one picture and one moment: 1-2 sentences (3 at the very most), about 15-45 characters, at most one line of dialogue each way, no line breaks. Split rather than pack.
5. Use proper pinyin with tone marks (nǐ hǎo), NOT tone numbers (ni3 hao3).
6. First, define all characters and key locations that appear in the story.
7. Each page should have a detailed image_prompt that references the character/location descriptions.

Difficulty level guidelines:
- beginner: Very simple sentences, 1-2 clauses max, basic grammar
- elementary: Simple sentences with some connectors, basic time expressions
- intermediate: More complex sentences, varied grammar patterns
- advanced: Natural flowing prose, ${level ? 'common idiomatic expressions' : 'idiomatic expressions within vocabulary'}

${READER_STANDARD}

CHARACTER & LOCATION DESCRIPTIONS:
- Define each character with: name, age range, appearance (hair, clothing, distinguishing features)
- Define key locations with: setting details, atmosphere, key visual elements
- These descriptions ensure visual consistency across all illustrations

IMAGE PROMPTS:
- Each page's image_prompt should be detailed and specific
- Reference character descriptions by name (the system will substitute the full description)
- Describe the specific scene, action, expressions, and composition
- Include lighting, mood, and camera angle if relevant
- Do NOT include any text or words in the image description
- Style should be: realistic illustration suitable for adult readers

Use the create_story tool to return the story.`;
}

// Model for story generation. Opus-class writing quality matters here — the
// stories are the product. (Previous models: claude-sonnet-4-20250514 was
// retired by Anthropic, then claude-sonnet-5.)
const STORY_MODEL = 'claude-opus-5';

// Tool definition for structured output
const CREATE_STORY_TOOL: Anthropic.Tool = {
  name: 'create_story',
  description: 'Create a graded reader story with characters, locations, and pages',
  input_schema: {
    type: 'object' as const,
    properties: {
      title_chinese: {
        type: 'string',
        description: 'The story title in Chinese characters'
      },
      title_english: {
        type: 'string',
        description: 'The story title in English'
      },
      characters: {
        type: 'object',
        description: 'Map of character names to their physical descriptions (age, hair, clothing, features)',
        additionalProperties: { type: 'string' }
      },
      locations: {
        type: 'object',
        description: 'Map of location names to their descriptions (setting, atmosphere, visual elements)',
        additionalProperties: { type: 'string' }
      },
      pages: {
        type: 'array',
        description: 'The story pages (6-10 short pages, one moment each)',
        items: {
          type: 'object',
          properties: {
            content_chinese: {
              type: 'string',
              description: 'The Chinese text for this page: 1-2 sentences (3 at most), about 15-45 characters, one short paragraph with no line breaks'
            },
            content_pinyin: {
              type: 'string',
              description: 'Pinyin with tone marks (e.g., nǐ hǎo)'
            },
            content_english: {
              type: 'string',
              description: 'English translation'
            },
            characters_in_scene: {
              type: 'array',
              items: { type: 'string' },
              description: 'Names of characters appearing in this scene'
            },
            location: {
              type: 'string',
              description: 'Name of the location for this scene'
            },
            image_prompt: {
              type: 'string',
              description: 'Detailed scene description for image generation'
            }
          },
          required: ['content_chinese', 'content_pinyin', 'content_english', 'image_prompt']
        }
      }
    },
    required: ['title_chinese', 'title_english', 'characters', 'locations', 'pages']
  }
};

function formatVocabList(vocabulary: VocabularyItem[]): string {
  return vocabulary.map(v => `- ${v.hanzi} (${v.pinyin}): ${v.english}`).join('\n');
}

/** The words a "level" story is written with. Word counts are the HSK 2.0 lists', cumulative. */
const LEVEL_WORDS: Record<DifficultyLevel, string> = {
  beginner: 'HSK 1 — the ~150 most basic words: people, family, food and drink, numbers, time, places, wanting and liking (我, 朋友, 家, 吃, 喝, 去, 买, 想, 喜欢, 今天)',
  elementary: 'HSK 1–2 — the ~300 most basic words: also work, shopping, getting around, weather, health, simple reasons and comparisons (上班, 便宜, 公共汽车, 下雨, 生病, 帮助, 已经, 因为)',
  intermediate: 'HSK 3–4 — the ~1,200 most common words: also plans, opinions, feelings, problems and how they were solved (决定, 其实, 担心, 经验, 解决, 认为)',
  advanced: 'up to HSK 5 — the ~2,500 most common words, as an adult would tell the story',
};

/** The word section of a "level" story's request, and what it says about the learner's own request. */
function levelRequest(vocabulary: VocabularyItem[], topic: string | undefined, difficulty: DifficultyLevel): { topic: string; words: string } {
  return {
    topic: topic
      ? `The learner asked for this, in their own words:
"""
${topic}
"""
Follow all of it. It may say what the story is about, which words or grammar the story should practise, or both; if it names no subject, choose one that suits the rest. Words it asks for are welcome even above the level — keep the sentences around them at the level. The page format and the pinyin rules stay as they are.`
      : 'Choose an everyday topic that suits the level.',
    words: `Words to write with: common, everyday words from ${LEVEL_WORDS[difficulty] ?? LEVEL_WORDS.beginner}.

${vocabulary.length
    ? `Words the learner already knows (prefer these where they fit):\n${formatVocabList(vocabulary)}`
    : 'The learner has not learned any words in this app yet.'}`,
  };
}

/**
 * Storytelling "lenses" for the daily reader. Lesson notes only change a few
 * times a week but a story is generated every day, so the TREATMENT rotates
 * daily even when the anchored material is identical — meeting the same
 * patterns across different framings beats one framing repeated.
 */
const STORY_LENSES = [
  'a warm slice-of-life scene from an ordinary day',
  'a light mystery — something small is missing or does not add up, and the explanation lands on the last page',
  'a comedy of errors — a small misunderstanding snowballs, then gets resolved',
  "a first-person diary entry recounting the day's events",
  'a dialogue-driven scene — mostly back-and-forth conversation between two people',
  'everyday phrases in an unexpected setting — familiar language somewhere you would not expect it',
  'a small outing or plan that does not go the way anyone expected',
];

/** Deterministic per-day lens, so retries of the same day agree. */
export function getDailyStoryLens(now = new Date()): string {
  const dayNumber = Math.floor(now.getTime() / 86_400_000);
  return STORY_LENSES[dayNumber % STORY_LENSES.length];
}

/**
 * Generate a graded reader story using Claude with tool use for structured output.
 *
 * options.targetVocabulary switches to best-effort mode ("story from today's
 * due cards"): the story is written from the full allowed vocabulary, and the
 * target words are woven in only where they fit naturally — a realistic story
 * that skips some targets beats a contrived one that forces them all in.
 *
 * options.lessonNotes threads in the tutor's recent lesson material so the
 * story can echo themes and phrasings the learner just covered in class.
 *
 * options.anchorOnLessonNotes (daily reader, when notes exist) inverts the
 * priorities: the lesson material becomes the story's FOUNDATION — scenes,
 * vocabulary and sentence patterns are built around it, and words appearing
 * verbatim in the notes are allowed even when they're outside the learned
 * vocabulary (meeting new lesson material in context is the point). Due-card
 * targets are demoted to secondary weave-ins.
 *
 * options.words = 'level' (services/story-words.ts: a learner with too few words) writes with the level's common
 * words instead of only the listed ones; `vocabulary` is then what they already know, and may be empty. The call
 * itself — model, limits, tool — is the same.
 */
export async function generateStory(
  apiKey: string,
  vocabulary: VocabularyItem[],
  topic?: string,
  difficulty: DifficultyLevel = 'beginner',
  options: {
    targetVocabulary?: VocabularyItem[];
    lessonNotes?: string;
    anchorOnLessonNotes?: boolean;
    /** Today's storytelling treatment (see STORY_LENSES). */
    lens?: string;
    /** One-line summaries of recent stories, to be explicitly NOT repeated. */
    recentStories?: string[];
    /** 'known' (default): only the listed vocabulary. 'level': the level's common words. */
    words?: StoryWordMode;
  } = {}
): Promise<GeneratedStory> {
  const client = new Anthropic({ apiKey });
  const system = storySystemPrompt(options.words ?? 'known');
  const level = options.words === 'level' ? levelRequest(vocabulary, topic?.trim(), difficulty) : null;
  // A level story has no "only these words" list for the lesson material to extend.
  const anchored = Boolean(options.anchorOnLessonNotes && options.lessonNotes && !level);

  const topicInstruction = level ? level.topic : topic
    ? `The story should be about: ${topic}`
    : anchored
      ? 'Choose a topic that grows naturally out of the lesson material below.'
      : 'Choose an appropriate topic based on the available vocabulary.';

  const lensSection = options.lens
    ? `
Today's treatment: write the story as ${options.lens}.
`
    : '';

  const recentStoriesSection = options.recentStories?.length
    ? `
The learner's recent stories are listed below. Do NOT reuse their settings,
characters, or plots — even when working from the same lesson material, find a
noticeably different angle:
${options.recentStories.map(s => `- ${s}`).join('\n')}
`
    : '';

  const lessonNotesSection = options.lessonNotes
    ? anchored
      ? `
STORY FOUNDATION — the learner's most recent lessons with their tutor:

${options.lessonNotes}

Anchor the story on this material: build the scenes around its situations and
themes, and feature its vocabulary and sentence patterns prominently — the
learner needs to meet exactly this lesson material again in context. In
addition to the allowed vocabulary list, you MAY use words and phrasings that
appear verbatim in the lesson material above; introduce them naturally and
repeat them across pages, since repetition is how they stick.
`
      : `
The learner's tutor recently covered the material below in their lessons. Where it
fits naturally, prefer these themes, phrasings, and sentence patterns — a story that
echoes what they just studied reinforces it. Do not force it; the notes are
inspiration, not requirements:

${options.lessonNotes}
`
    : '';

  const targetSection = options.targetVocabulary?.length
    ? anchored
      ? `
Also due for review today (SECONDARY — the lesson material above comes first).
Weave a few of these in where they fit naturally, and skip any that don't:
${formatVocabList(options.targetVocabulary)}
`
      : `
TARGET words (the learner's cards due for review today). Weave in as many as fit NATURALLY:
${formatVocabList(options.targetVocabulary)}

IMPORTANT: Do NOT write a contrived story just to cram target words in. A realistic,
natural story that features fewer of the target words is much better than an awkward
one that forces them all. Let the target words guide the choice of topic and scenes,
then let the story breathe — skip any target word that doesn't fit.
`
    : '';

  const userPrompt = `Create a graded reader story at the "${difficulty}" level.

${topicInstruction}
${lensSection}
${level ? level.words : `Available vocabulary (you MUST only use these words${anchored ? ', plus words appearing in the lesson material' : ''}):
${formatVocabList(vocabulary)}`}
${lessonNotesSection}${targetSection}${recentStoriesSection}
Remember:
- ${level ? 'Common words of the level, known words first; bring the important new words back on later pages' : `Use ONLY the vocabulary provided above${anchored ? ' (plus lesson-material words)' : ''}`}
- Create 6-10 short pages, 1-2 sentences each (one picture, one moment)
- Each page needs an image_prompt for illustration
- Use proper pinyin with tone marks

Use the create_story tool to return your story.`;

  console.log('[Story] Generating story:', JSON.stringify({
    model: STORY_MODEL,
    difficulty,
    topic: topic || null,
    words: options.words ?? 'known',
    vocabulary_count: vocabulary.length,
    target_count: options.targetVocabulary?.length ?? 0,
    has_lesson_notes: Boolean(options.lessonNotes),
    anchored_on_lesson_notes: anchored,
    lens: options.lens ?? null,
    recent_story_count: options.recentStories?.length ?? 0,
  }));

  // One repair round: pages over the reader page standard (too many
  // sentences / characters, line breaks) are sent back to be split.
  const messages: Anthropic.MessageParam[] = [{ role: 'user', content: userPrompt }];
  let response = await client.messages.create({
    model: STORY_MODEL,
    max_tokens: 8000,
    messages,
    system,
    tools: [CREATE_STORY_TOOL],
    tool_choice: { type: 'tool', name: 'create_story' },
  });
  {
    const firstTool = response.content.find(c => c.type === 'tool_use');
    const draft = firstTool && firstTool.type === 'tool_use' ? (firstTool.input as GeneratedStory) : null;
    const warnings = draft?.pages && Array.isArray(draft.pages) ? readerPageWarnings({ difficulty_level: difficulty, pages: draft.pages }) : [];
    if (firstTool && firstTool.type === 'tool_use' && warnings.length > 0) {
      console.log('[Story] Pages over the page standard, asking for a split:', warnings.map(w => w.message).join(' | '));
      messages.push(
        { role: 'assistant', content: response.content },
        {
          role: 'user',
          content: [{
            type: 'tool_result',
            tool_use_id: firstTool.id,
            is_error: true,
            content: `Some pages are too long for a graded reader. Split them so every page is one picture and one moment — 1-2 sentences (3 at most), about 15-45 characters, no line breaks — adding pages as needed (each with its own image_prompt), and call create_story again with the COMPLETE story:\n\n${warnings.map(w => `- ${w.message}`).join('\n')}`,
          }],
        },
      );
      response = await client.messages.create({
        model: STORY_MODEL,
        max_tokens: 8000,
        messages,
        system,
        tools: [CREATE_STORY_TOOL],
        tool_choice: { type: 'tool', name: 'create_story' },
      });
    }
  }

  console.log('[Story] AI response:', JSON.stringify({
    stop_reason: response.stop_reason,
    content_blocks: response.content.map(c => c.type),
    input_tokens: response.usage?.input_tokens,
    output_tokens: response.usage?.output_tokens,
  }));

  // Opus 5 / Fable-generation models can end with a safety refusal instead of
  // the forced tool call — surface it distinctly so the reader is marked
  // failed with a diagnosable message rather than a generic parse error.
  if (response.stop_reason === 'refusal') {
    throw new Error('Story generation was refused by the model (stop_reason: refusal)');
  }

  // Find the tool use block
  const toolUse = response.content.find(c => c.type === 'tool_use');
  if (!toolUse || toolUse.type !== 'tool_use') {
    console.error('[Story] No tool_use block in response; stop_reason:', response.stop_reason);
    throw new Error(`No tool use in AI response (stop_reason: ${response.stop_reason})`);
  }

  const result = toolUse.input as GeneratedStory;

  // Validate structure
  if (!result.title_chinese || !result.title_english || !result.pages || !Array.isArray(result.pages)) {
    console.error('[Story] Invalid story structure; keys present:', Object.keys(result || {}).join(', '));
    throw new Error('Invalid story structure from AI');
  }

  if (result.pages.length < 1) {
    throw new Error('Story must have at least one page');
  }
  const stillLong = readerPageWarnings({ difficulty_level: difficulty, pages: result.pages });
  if (stillLong.length) console.warn('[Story] Pages still over the page standard after repair:', stillLong.map(w => w.message).join(' | '));

  // Ensure characters and locations exist (provide defaults if missing)
  result.characters = result.characters || {};
  result.locations = result.locations || {};

  // Expand image prompts with character and location descriptions
  for (const page of result.pages) {
    page.image_prompt = expandImagePrompt(
      page.image_prompt,
      page.characters_in_scene || [],
      page.location || '',
      result.characters,
      result.locations
    );
  }

  return result;
}

/**
 * Expand an image prompt by substituting character and location descriptions
 */
function expandImagePrompt(
  basePrompt: string,
  charactersInScene: string[],
  locationName: string,
  allCharacters: Record<string, string>,
  allLocations: Record<string, string>
): string {
  const parts: string[] = [];

  // Add location context if available
  if (locationName && allLocations[locationName]) {
    parts.push(`Setting: ${allLocations[locationName]}`);
  }

  // Add character descriptions for characters in this scene
  if (charactersInScene.length > 0) {
    const characterDescriptions = charactersInScene
      .filter(name => allCharacters[name])
      .map(name => `${name}: ${allCharacters[name]}`);

    if (characterDescriptions.length > 0) {
      parts.push(`Characters present: ${characterDescriptions.join('; ')}`);
    }
  }

  // Add the scene-specific prompt
  parts.push(`Scene: ${basePrompt}`);

  return parts.join('\n\n');
}

/**
 * Generate an illustration for a reader page using Google Nano Banana (Gemini Flash Image)
 */
export async function generatePageImage(
  geminiKey: string,
  imagePrompt: string,
  pageId: string,
  bucket: R2Bucket,
  /** R2 folder: reader pages by default; lesson illustrations use lesson-images. */
  prefix = 'reader-images',
): Promise<string | null> {
  console.log('[Image] Generating image for page:', pageId);
  console.log('[Image] Prompt:', imagePrompt);

  if (!geminiKey) {
    console.log('[Image] No Gemini API key configured');
    return null;
  }

  try {
    // Nano Banana (GEMINI_IMAGE_MODELS in services/gemini.ts) draws the picture
    // The imagePrompt already contains expanded character/location descriptions
    const fullPrompt = `Create a high-quality illustration for a Chinese language learning book for adults.

${imagePrompt}

Style guidelines:
- Realistic illustration style with warm, inviting colors
- Clear composition focusing on the main subjects
- Expressive characters with visible emotions and body language
- Rich environmental details that support the scene
- No text, words, or writing in the image
- Suitable for adult language learners`;

    let data: {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string; inlineData?: { mimeType?: string; data?: string } }> } }>;
    };
    try {
      const result = await geminiGenerateContent<typeof data>({
        apiKey: geminiKey,
        models: GEMINI_IMAGE_MODELS,
        label: 'illustration',
        body: () => ({
          contents: [{ parts: [{ text: fullPrompt }] }],
          generationConfig: { responseModalities: ['IMAGE'] },
        }),
      });
      data = result.data;
      console.log('[Image] Drawn with', result.model);
    } catch (err) {
      console.error('[Image] Image model error:', err instanceof Error ? err.message : err);
      return null;
    }

    // Find the image part in the response (note: API uses camelCase)
    const imagePart = data.candidates?.[0]?.content?.parts?.find(
      part => part.inlineData?.data
    );
    const imageData = imagePart?.inlineData?.data;

    if (!imageData) {
      console.error('[Image] No image data in response');
      console.log('[Image] Response structure:', JSON.stringify(data).slice(0, 500));
      return null;
    }

    const mimeType = imagePart?.inlineData?.mimeType || 'image/png';
    const extension = mimeType === 'image/jpeg' ? 'jpg' : 'png';
    console.log('[Image] Got image data, mime type:', mimeType, 'storing in R2...');

    // Decode base64 image
    const imageBytes = Uint8Array.from(atob(imageData), c => c.charCodeAt(0));

    // Store in R2
    const key = `${prefix}/${pageId}.${extension}`;
    await bucket.put(key, imageBytes.buffer as ArrayBuffer, {
      httpMetadata: {
        contentType: mimeType,
      },
    });

    console.log('[Image] Stored image with key:', key);
    return key;
  } catch (error) {
    console.error('[Image] Image generation failed:', error);
    return null;
  }
}

/**
 * Get the R2 key for a reader page image
 */
export function getReaderImageKey(pageId: string): string {
  return `reader-images/${pageId}.png`;
}
