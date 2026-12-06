#!/usr/bin/env bash
# PROJECT TITAN — Deterministic Cloud Run Revision Rollback Script
# Usage: ./deploy/rollback-cloudrun.sh <SERVICE_NAME> <PROJECT_ID> <REGION> <TARGET_REVISION> [VERIFY_URL]
set -euo pipefail

SERVICE_NAME="${1:?Missing SERVICE_NAME (e.g. project-titan-staging)}"
PROJECT_ID="${2:?Missing GCP PROJECT_ID}"
REGION="${3:-asia-southeast1}"
TARGET_REVISION="${4:?Missing TARGET_REVISION (list via: gcloud run revisions list --service $SERVICE_NAME --region $REGION)}"
VERIFY_URL="${5:-}"

if ! command -v gcloud >/dev/null 2>&1; then
  echo "BLOCKED_EXTERNAL: gcloud CLI is not installed in this environment."
  exit 2
fi

echo "[TITAN-ROLLBACK] Shifting 100% traffic of ${SERVICE_NAME} (${REGION}) to revision ${TARGET_REVISION}..."
gcloud run services update-traffic "${SERVICE_NAME}" \
  --project "${PROJECT_ID}" \
  --region "${REGION}" \
  --to-revisions "${TARGET_REVISION}=100"

if [ -n "${VERIFY_URL}" ]; then
  echo "[TITAN-ROLLBACK] Executing post-rollback smoke tests against ${VERIFY_URL}..."
  node deploy/smoke-test.mjs "${VERIFY_URL}"
fi

echo "[TITAN-ROLLBACK] Traffic rollback completed cleanly."
