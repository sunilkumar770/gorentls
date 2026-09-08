#!/usr/bin/env bash
# ==============================================================================
# scripts/refresh_schema.sh
# Dumps the live database schema snapshot into supabase/schema/
# Commit this snapshot after every migration to detect unexpected schema drift in PRs.
# ==============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
SCHEMA_DIR="${PROJECT_ROOT}/supabase/schema"
SCHEMA_FILE="${SCHEMA_DIR}/schema_snapshot.sql"

mkdir -p "${SCHEMA_DIR}"

echo "📡 Refreshing Supabase database schema snapshot..."

if command -v supabase &> /dev/null; then
  echo "Using Supabase CLI to dump schema..."
  supabase db dump --schema public --file "${SCHEMA_FILE}" || {
    echo "⚠️ Supabase CLI dump failed or not linked. Checking pg_dump fallback..."
  }
fi

if [ ! -s "${SCHEMA_FILE}" ] && [ -n "${SUPABASE_DB_URL:-}" ]; then
  echo "Using pg_dump with SUPABASE_DB_URL..."
  pg_dump "${SUPABASE_DB_URL}" --schema-only --schema=public --no-owner --no-privileges > "${SCHEMA_FILE}"
fi

if [ -s "${SCHEMA_FILE}" ]; then
  echo "✅ Schema snapshot successfully written to ${SCHEMA_FILE}"
else
  echo "ℹ️ Note: Provide SUPABASE_DB_URL or run 'supabase link' to pull full pg_dump snapshot."
fi
