/**
 * Question bank cleanup: finds seeded template junk and ARCHIVES it (status → archived; rows are
 * kept, so old attempts and reports still resolve). Nothing is deleted.
 *
 * Rules (scripts/lib/question-rules.ts), applied only to provenance=synthetic_sample:
 *   meta-topic      "…অধ্যায়ের অন্তর্ভুক্ত টপিক কোনটি?"
 *   filler-explain  "<topic> — সংক্ষেপে ব্যাখ্যা করো।"
 *   numeric-clone   one template, only the numbers changed: keep --keep (3) per template
 *   duplicate       same normalised stem as an earlier question
 * Questions listed in a non-archived exam are never touched.
 *
 *   npx tsx scripts/questions-archive-junk.ts            dry run: report per subject
 *   npx tsx scripts/questions-archive-junk.ts --apply    archive them
 *   options: --keep=3 --min=5
 *
 * Undo: every archived row gets tag "junk:<rule>"; set those back to published if needed.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { audit, loadCollection, pool, updateMany, type Json } from './lib/db.js';
import {
  classifyJunk,
  JUNK_RULE_LABEL,
  type JunkRule,
  type QuestionLike,
} from './lib/question-rules.js';

const arg = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const apply = process.argv.includes('--apply');
const keepPerTemplate = Number(arg('keep') ?? 3);
const minTemplateSize = Number(arg('min') ?? 5);

type Q = QuestionLike & Json & { tags?: string[]; version?: number; versions?: Json[] };

try {
  const [questions, exams, subjects] = await Promise.all([
    loadCollection<Q>('questions'),
    loadCollection<{ id: string; status?: string; questionIds?: string[] }>('exams'),
    loadCollection<{ id: string; name: { bn: string; en: string } }>('subjects'),
  ]);
  const protectedIds = new Set(
    exams.filter((e) => e.status !== 'archived').flatMap((e) => e.questionIds ?? []),
  );
  const junk = classifyJunk(questions, { keepPerTemplate, minTemplateSize, protectedIds });
  const subjectName = new Map(subjects.map((s) => [s.id, s.name.en]));

  const rules = Object.keys(JUNK_RULE_LABEL) as JunkRule[];
  const rows = new Map<string, Record<string, number>>();
  for (const q of questions) {
    const r = rows.get(q.subjectId) ?? {
      total: 0,
      published: 0,
      archive: 0,
      ...Object.fromEntries(rules.map((x) => [x, 0])),
    };
    r.total++;
    if (q.status === 'published') r.published++;
    const rule = junk.get(q.id);
    if (rule) {
      r.archive++;
      r[rule]++;
    }
    rows.set(q.subjectId, r);
  }
  const table = [...rows.entries()]
    .filter(([, r]) => r.archive > 0)
    .sort((a, b) => b[1].archive - a[1].archive)
    .map(([id, r]) => ({
      subject: `${subjectName.get(id) ?? id} (${id})`,
      published: r.published,
      archive: r.archive,
      ...Object.fromEntries(rules.map((x) => [x, r[x]])),
      leftPublished: r.published - r.archive,
    }));
  console.log(
    `${questions.length} questions; ${junk.size} junk (${apply ? 'archiving' : 'dry run'})`,
  );
  console.table(table);
  for (const rule of rules) console.log(`  ${rule}: ${JUNK_RULE_LABEL[rule]}`);

  mkdirSync('storage/reports', { recursive: true });
  const file = `storage/reports/question-cleanup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  writeFileSync(
    file,
    JSON.stringify(
      { apply, keepPerTemplate, minTemplateSize, table, ids: Object.fromEntries(junk) },
      null,
      2,
    ),
  );
  console.log(`Report: ${file}`);

  if (apply && junk.size) {
    const at = new Date().toISOString();
    const updated = questions
      .filter((q) => junk.has(q.id))
      .map((q) => {
        const rule = junk.get(q.id)!;
        const version = (q.version ?? 1) + 1;
        return {
          ...q,
          status: 'archived',
          tags: [...new Set([...(q.tags ?? []), `junk:${rule}`])],
          version,
          versions: [
            ...(q.versions ?? []),
            {
              version,
              at,
              by: 'questions-archive-junk',
              summary: `Archived: ${JUNK_RULE_LABEL[rule]}`,
            },
          ],
          updatedAt: at,
        };
      });
    await updateMany('questions', updated);
    await audit(
      'questions.archive_junk',
      `${updated.length} template questions archived`,
      table.map((r) => `${r.subject}: ${r.archive}`).join('; '),
    );
    console.log(`✔ Archived ${updated.length} questions.`);
  } else if (!apply) {
    console.log('Dry run. Re-run with --apply to archive.');
  }
} finally {
  await pool.end();
}
