#!/usr/bin/env bash
set -euo pipefail

# Simple wrapper around Bumblebee
# Usage: ./scripts/scan_bumblebee.sh [profile]
# Profiles: baseline, project, deep

PROFILE="${1:-project}"

echo "Running Bumblebee scan with profile: ${PROFILE}"
OUTPUT_DIR="${PWD}/security_scans"
mkdir -p "${OUTPUT_DIR}"

TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
OUTFILE="${OUTPUT_DIR}/bumblebee_${PROFILE}_${TIMESTAMP}.ndjson"

# For project-level scan, restrict to your code roots
if [ "${PROFILE}" = "project" ]; then
  bumblebee scan --profile project \
    --root "${PWD}" \
    > "${OUTFILE}"
else
  bumblebee scan --profile "${PROFILE}" > "${OUTFILE}"
fi

echo "Scan completed. Output written to: ${OUTFILE}"
