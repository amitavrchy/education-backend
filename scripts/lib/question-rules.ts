/**
 * Pure helpers for the question-bank scripts (junk cleanup, NCTB extraction): stem
 * normalisation, duplicate keys and the template-junk rules. No I/O, so they are unit-tested.
 */
import { createHash } from 'node:crypto';

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';

export interface QuestionLike {
  id: string;
  subjectId: string;
  chapterId?: string;
  stem: string;
  status?: string;
  provenance?: string;
}

export type JunkRule = 'meta-topic' | 'filler-explain' | 'numeric-clone' | 'duplicate';

export const JUNK_RULE_LABEL: Record<JunkRule, string> = {
  'meta-topic': 'Template stem "…অধ্যায়ের অন্তর্ভুক্ত টপিক কোনটি?"',
  'filler-explain': 'Template stem "<topic> — সংক্ষেপে ব্যাখ্যা করো।"',
  'numeric-clone': 'Same template with only the numbers changed (extra copies)',
  duplicate: 'Same stem as an earlier question',
};

/** Bangla digits → ASCII. */
export const asciiDigits = (s: string) => s.replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));

/** Lower-case, ASCII digits, no LaTeX spacing/markup, no punctuation, single spaces. */
export function normalizeStem(stem: string): string {
  return asciiDigits(stem)
    .toLowerCase()
    .replace(/\\[,;:! ]/g, ' ')
    .replace(/\\(text|mathrm|mathbf|dfrac|frac)\b/g, ' ')
    .replace(/[$*_`#{}()[\]"'“”‘’«»।?.,:;!—–\-~^\\|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const stemHash = (stem: string) =>
  createHash('sha1').update(normalizeStem(stem)).digest('hex').slice(0, 12);

/** The stem with every number replaced by N and every quoted name by X. */
export const templateKey = (stem: string) =>
  normalizeStem(stem.replace(/[“"«][^”"»]*[”"»]/g, ' X '))
    .replace(/\d+(?:\.\d+)?/g, 'N')
    .replace(/\s+/g, ' ');

const META_TOPIC = /অধ্যায়ের অন্তর্ভুক্ত টপিক কোনটি/;
const FILLER_EXPLAIN = /^[^\n]{1,120}\s—\s*সংক্ষেপে ব্যাখ্যা করো।/;

/**
 * Decides which seeded questions are template junk. Only `synthetic_sample` questions that are
 * not archived yet are looked at; `protectedIds` (e.g. used by a live exam) are never picked.
 * For numeric clones the first `keepPerTemplate` of a template (by id) stay published.
 */
export function classifyJunk(
  questions: QuestionLike[],
  opts: { keepPerTemplate?: number; minTemplateSize?: number; protectedIds?: Set<string> } = {},
): Map<string, JunkRule> {
  const keep = opts.keepPerTemplate ?? 3;
  const minSize = opts.minTemplateSize ?? 5;
  const protectedIds = opts.protectedIds ?? new Set<string>();
  const out = new Map<string, JunkRule>();
  const candidates = questions
    .filter((q) => q.provenance === 'synthetic_sample' && q.status !== 'archived')
    .sort((a, b) => a.id.localeCompare(b.id, 'en', { numeric: true }));

  for (const q of candidates) {
    if (META_TOPIC.test(q.stem)) out.set(q.id, 'meta-topic');
    else if (FILLER_EXPLAIN.test(q.stem)) out.set(q.id, 'filler-explain');
  }

  const groups = new Map<string, QuestionLike[]>();
  for (const q of candidates) {
    if (out.has(q.id)) continue;
    const key = templateKey(q.stem);
    if (!key.includes('N')) continue;
    const k = `${q.subjectId}|${key}`;
    groups.set(k, [...(groups.get(k) ?? []), q]);
  }
  for (const group of groups.values()) {
    if (group.length < minSize) continue;
    // Protected questions count towards the ones kept.
    const kept = new Set(group.filter((q) => protectedIds.has(q.id)).map((q) => q.id));
    for (const q of group) if (kept.size < keep && !kept.has(q.id)) kept.add(q.id);
    for (const q of group) if (!kept.has(q.id)) out.set(q.id, 'numeric-clone');
  }

  const seen = new Set<string>();
  for (const q of candidates) {
    if (out.has(q.id)) continue;
    const k = `${q.subjectId}|${normalizeStem(q.stem)}`;
    if (seen.has(k)) out.set(q.id, 'duplicate');
    else seen.add(k);
  }

  for (const id of protectedIds) out.delete(id);
  return out;
}

/** Pages of a textbook that hold end-of-chapter exercises. */
export const EXERCISE_HEADING =
  /অনুশীলনী|বহুনির্বাচনি প্রশ্ন|বহুনির্বাচনী প্রশ্ন|সৃজনশীল প্রশ্ন|সংক্ষিপ্ত (?:উত্তর )?প্রশ্ন|ধারণাগত প্রশ্ন|গাণিতিক (?:প্রশ্ন|সমস্যা)|প্রশ্নাবলি|অনুধাবনমূলক প্রশ্ন|\bExercises?\b|Answer the (?:following )?questions|Multiple choice questions|Creative questions/i;

const NUMBERED_LINE = /^\s*(?:[০-৯0-9]{1,2}|[কখগঘ])\s*[.।)]/gm;

/**
 * Marks exercise pages: a page with an exercise heading starts an exercise block that runs
 * until the next chapter start; a page with many numbered lines and question marks also counts.
 */
export function exercisePages(
  pages: { pageNumber: number; heading?: string; body: string }[],
  chapterStarts: Set<number>,
): number[] {
  const out: number[] = [];
  let inBlock = false;
  for (const p of [...pages].sort((a, b) => a.pageNumber - b.pageNumber)) {
    const text = `${p.heading ?? ''}\n${p.body}`;
    if (chapterStarts.has(p.pageNumber) || /^#\s+.*অধ্যায়/m.test(p.body)) inBlock = false;
    if (EXERCISE_HEADING.test(text)) inBlock = true;
    const numbered = (p.body.match(NUMBERED_LINE) ?? []).length;
    const asks = (p.body.match(/[?？]/g) ?? []).length;
    if (inBlock || (numbered >= 4 && asks >= 3)) out.push(p.pageNumber);
  }
  return out;
}

/** Bangla word tokens (2+ letters) for cheap overlap scoring. */
export const tokens = (s: string) =>
  new Set(
    normalizeStem(s)
      .split(' ')
      .filter((w) => w.length >= 2 && !/^\d+$/.test(w)),
  );

export function overlap(a: Set<string>, b: Set<string>): number {
  let n = 0;
  for (const w of a) if (b.has(w)) n++;
  return n;
}
