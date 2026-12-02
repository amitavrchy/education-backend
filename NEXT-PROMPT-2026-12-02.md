# Next session prompt (2026-12-02)

Paste the block below into a new Claude Code session opened in `/Users/softvence/Desktop/projects/learning`.

---

ShikkhaAI-র বাকি কাজ শেষ করো। Reply Banglish-এ দাও।

## Context
Four repos are in `/Users/softvence/Desktop/projects/learning`:

| Repo | Branch | What it is |
| --- | --- | --- |
| `education-ai` | `feat/gemini` | FastAPI + Gemini, port 8100 |
| `education-backend` | `feat/book-avatar` | NestJS + Prisma, port 4000 |
| `education-frontend` | `feat/live` | Next.js, port 3001 |
| `education-flutter` | `feat/api-integration` | Riverpod mobile app |

Before starting, read these:
- `education-backend/HANDOFF-2026-11-27.md`
- `education-backend/QA-AUDIT-2026-11-28.md`
- `education-flutter/PROGRESS.md` (Session 7 and 8)

Already done:
- Demo and mock wording is removed from the live (API) mode.
- FCM push works. The key is in `education-backend/secrets/` (gitignored); `.env` has `PUSH_PROVIDER=fcm`.
- The NCTB physics book (`book-ssc-physics`) is ingested.

## Rules
- Keep secrets only in gitignored `.env` or `secrets/` files. Never send the user's email or personal data to an outside service.
- Do not run `dart format` on the whole Flutter repo; format only new files.
- Destructive DB operations: archive instead of delete. Ask before deleting real rows.
- Commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Push with the `amitavrchy` account (the active gh account has no push access):
  `H='!f(){ echo username=amitavrchy; echo "password=$(gh auth token --user amitavrchy)"; }; f'; git -c credential.helper= -c "credential.helper=$H" push origin <branch>:<branch>`
- After each task, run the tests and keep them green:
  - AI service: `uv run pytest`
  - Backend: `npx vitest run` and `npx tsc --noEmit`
  - Web: `npx vitest run`, `npx tsc --noEmit` and `npx next build`
  - Flutter: `flutter analyze` and `flutter test`
  - Device check: `flutter drive --driver=test_driver/integration_test.dart --target=integration_test/live_app_test.dart -d emulator-5554 --dart-define=USE_MOCK_API=false --dart-define=API_BASE_URL=http://10.0.2.2:4000/api/v1`

## Tasks
1. **Question bank cleanup.** Many seeded questions are template junk, for example stems like "…অধ্যায়ের অন্তর্ভুক্ত টপিক কোনটি?".
   - Find them with a script and set them to archived (status/visibility). Do not delete them.
   - Report the count per subject.
2. **Real questions for every class and subject.** The question bank must have some real questions of every type for every class, not only physics.
   - **Coverage:** every class and subject in the curriculum. Check the curriculum seed for the list: SSC (classes 9–10) and HSC (classes 11–12), plus any lower classes it has.
   - **Types:** every type the app supports (see `QuestionType` in the contracts). At least:
     - MCQ: single answer and multiple-completion (বহুপদী সমাপ্তিসূচক).
     - Creative (সৃজনশীল), with stem and parts ক–ঘ.
     - Short answer and broad answer.
     - Numerical/math, with steps.
     - Fill in the blanks, true/false and matching, where the subject uses them.
     - Language subjects: grammar, comprehension passages and translation.
   - **Minimum per chapter:** about 5 MCQ, 2 creative and 3 short-answer questions, each with answer, explanation and marks.
   - **Source, in priority order:**
     1. NCTB textbook exercise questions: ingest the PDFs from nctb.gov.bd with `scripts/ingest-nctb.sh`, then use `POST /questions/extract` (education-ai `/v1/documents/questions`).
     2. Where the book has no exercise, generate board-style questions with AI from the ingested book pages. Label them "বোর্ড-ধাঁচের অনুশীলনী" (board-style practice), and never present them as actual board questions.
   - **Every question records:** class, subject, chapter, topic, type, difficulty and source ("NCTB পাঠ্যবই, পৃষ্ঠা N" or "AI-তৈরি অনুশীলনী"). Save as `published`.
   - **Order:** start with physics, which is already ingested, then do the other subjects one by one.
   - **Quality:** deduplicate. Spot-check about 10 questions per subject for correct answers and Bangla spelling.
   - **Quota:** mind the Gemini daily quota (fallback chain, `DAILY_QUOTA_EXHAUSTED`). Make the script rerunnable and resumable, so it skips chapters that are already done.
   - **Report:** at the end, a coverage table of class × subject × type with question counts. Fill any empty cells.
3. **Production seed mode.** Add a catalog-only seed mode (for example `SEED_MODE=catalog`).
   - It seeds only the curriculum, boards, books, plans and the admin, with no demo users, payments or attempts.
   - Document it in `.env.example` and the README.
4. **QA leftovers.** The QA audit left challenge `chl-mwztm0nzef1f4f14`, ticket `tk-mwztm0q7da3eb1c2`, and probe conversations and audio lessons.
   - Ask the user first. Delete them only if the user agrees.
5. **Release build config.**
   - Flutter: document the release command. `USE_MOCK_API` defaults to `true`, so a release build must pass `--dart-define=USE_MOCK_API=false --dart-define=API_BASE_URL=<prod>`. Consider adding a `scripts/build-release.sh`.
   - Android: set up signing config placeholders (`key.properties`, gitignored).
   - Web: set `NEXT_PUBLIC_USE_MOCK_API=false`.
6. **Deployment plan.** Ask the user which host to use for each service:
   - Backend and AI service: for example Render, Railway or a VPS.
   - Web: for example Netlify or Vercel.
   - Database: Postgres.

   Then write the env checklist and do the setup. Production guards already exist: in production, console SMS/email and demo auth are refused.
7. Write `HANDOFF-<date>.md` in all four repos, then commit and push.
