#!/usr/bin/env bash
# One-time project setup: APIs, Artifact Registry, service accounts, and the
# Ollama API key in Secret Manager. Safe to re-run.
#
#   ./deploy/setup.sh
#
# The key is read from OLLAMA_API_KEY, or prompted for (input hidden).
set -euo pipefail
cd "$(dirname "$0")/.."
source deploy/config.sh

echo "==> Project: $PROJECT_ID, region: $REGION"

echo "==> Enabling APIs"
gcloud services enable --project "$PROJECT_ID" \
  run.googleapis.com \
  cloudbuild.googleapis.com \
  artifactregistry.googleapis.com \
  secretmanager.googleapis.com \
  iam.googleapis.com

echo "==> Artifact Registry repository: $REPO"
if ! gcloud artifacts repositories describe "$REPO" --project "$PROJECT_ID" --location "$REGION" >/dev/null 2>&1; then
  gcloud artifacts repositories create "$REPO" --project "$PROJECT_ID" --location "$REGION" \
    --repository-format docker --description "KMB route assistant images"
fi

echo "==> Service accounts"
for sa in "$AGENT_SA" "$UI_SA"; do
  if ! gcloud iam service-accounts describe "${sa}@${PROJECT_ID}.iam.gserviceaccount.com" --project "$PROJECT_ID" >/dev/null 2>&1; then
    gcloud iam service-accounts create "$sa" --project "$PROJECT_ID" --display-name "KMB assistant: $sa"
  fi
done

echo "==> Secret: $SECRET_NAME"
if [[ -z "${OLLAMA_API_KEY:-}" ]]; then
  read -rsp "Ollama API key (input hidden, leave empty to keep the current one): " OLLAMA_API_KEY
  echo
fi
if ! gcloud secrets describe "$SECRET_NAME" --project "$PROJECT_ID" >/dev/null 2>&1; then
  gcloud secrets create "$SECRET_NAME" --project "$PROJECT_ID" --replication-policy automatic
fi
if [[ -n "${OLLAMA_API_KEY:-}" ]]; then
  printf '%s' "$OLLAMA_API_KEY" | gcloud secrets versions add "$SECRET_NAME" --project "$PROJECT_ID" --data-file=-
fi

# Only the agent can read the key.
gcloud secrets add-iam-policy-binding "$SECRET_NAME" --project "$PROJECT_ID" \
  --member "serviceAccount:${AGENT_SA_EMAIL}" --role roles/secretmanager.secretAccessor >/dev/null

echo "==> Done. Next: ./deploy/deploy.sh"
