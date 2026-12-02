#!/usr/bin/env bash
# Extracts the exercise questions (MCQ, সৃজনশীল, short) of ingested NCTB books into the question
# bank as published questions. Rerunnable: it resumes where it stopped (e.g. after the Gemini daily
# quota ran out) and never saves a stem twice. Needs the API, AI service and Postgres running.
#   PASSWORD=… scripts/ingest-nctb-questions.sh [book-id ...]   # default: book-ssc-physics-bn
set -uo pipefail
cd "$(dirname "$0")/.."
export API=${API:-http://localhost:4000/api/v1} ADMIN=${ADMIN:-super@shikkha.ai} PASSWORD=${PASSWORD:-demo-password-123}
for book in ${*:-book-ssc-physics-bn}; do
  npx tsx scripts/nctb-questions.ts "$book"
  rc=$?
  [[ $rc == 75 ]] && { echo "Quota reached; run this script again tomorrow."; exit 75; }
  [[ $rc != 0 ]] && exit $rc
done
