#!/usr/bin/env bash
# Brings the NCTB textbooks of every SSC subject and the NCTB HSC books (Bangla সাহিত্যপাঠ,
# English for Today, ICT) into ShikkhaAI and the bundled seed — see scripts/nctb-all.ts:
# download → ingest (Gemini reads every page) → approve → exercise questions → export to
# prisma/seed-data/nctb-content.json.gz. Rerunnable; resumes after a Gemini daily-quota stop (exit 75).
# Needs the API (:4000), the AI service, Redis and Postgres running.
#   PASSWORD=… scripts/ingest-nctb.sh                 # all books
#   PASSWORD=… scripts/ingest-nctb.sh physics bangla-1  # some (keys in scripts/lib/nctb-books.ts)
#   NCTB_HSC_PAGE=<NCTB class 11–12 page URL> …        # to find the HSC PDFs (or drop them in storage/nctb/<key>-bn.pdf)
set -uo pipefail
cd "$(dirname "$0")/.."
export API=${API:-http://localhost:4000/api/v1} ADMIN=${ADMIN:-super@shikkha.ai} PASSWORD=${PASSWORD:-demo-password-123}
exec npx tsx scripts/nctb-all.ts "$@"
