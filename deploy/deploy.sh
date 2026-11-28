#!/usr/bin/env bash
# Build both images with Cloud Build and deploy them to Cloud Run.
#
#   ./deploy/deploy.sh            # build + deploy
#   SKIP_BUILD=1 TAG=<tag> ./deploy/deploy.sh   # redeploy an existing tag
#
# Run ./deploy/setup.sh once first.
set -euo pipefail
cd "$(dirname "$0")/.."
source deploy/config.sh

TAG="${TAG:-$(date +%Y%m%d-%H%M%S)}"

if [[ -z "${SKIP_BUILD:-}" ]]; then
  echo "==> Building images (tag $TAG)"
  gcloud builds submit . --project "$PROJECT_ID" --region "$REGION" \
    --config deploy/cloudbuild.yaml \
    --substitutions "_REGION=${REGION},_REPO=${REPO},_TAG=${TAG}"
fi

echo "==> Deploying agent: $AGENT_SERVICE (private)"
gcloud run deploy "$AGENT_SERVICE" --project "$PROJECT_ID" --region "$REGION" \
  --image "${IMAGE_BASE}/agent:${TAG}" \
  --service-account "$AGENT_SA_EMAIL" \
  --no-allow-unauthenticated \
  --set-secrets "OLLAMA_API_KEY=${SECRET_NAME}:latest" \
  --set-env-vars "^@^OLLAMA_MODEL=${OLLAMA_MODEL}@LLM_MODELS=${LLM_MODELS}" \
  --cpu 1 --memory 1Gi \
  --concurrency 40 \
  --timeout 300 \
  --min-instances 0 --max-instances "$AGENT_MAX_INSTANCES"

AGENT_URL="$(gcloud run services describe "$AGENT_SERVICE" --project "$PROJECT_ID" --region "$REGION" --format 'value(status.url)')"

# Only the UI's service account may call the agent.
gcloud run services add-iam-policy-binding "$AGENT_SERVICE" --project "$PROJECT_ID" --region "$REGION" \
  --member "serviceAccount:${UI_SA_EMAIL}" --role roles/run.invoker >/dev/null

echo "==> Deploying UI: $UI_SERVICE (public)"
gcloud run deploy "$UI_SERVICE" --project "$PROJECT_ID" --region "$REGION" \
  --image "${IMAGE_BASE}/ui:${TAG}" \
  --service-account "$UI_SA_EMAIL" \
  --allow-unauthenticated \
  --set-env-vars "AGENT_URL=${AGENT_URL}/agent/kmb_bus,AGENT_AUDIENCE=${AGENT_URL}" \
  --cpu 1 --memory 1Gi \
  --concurrency 80 \
  --timeout 300 \
  --session-affinity \
  --min-instances 0 --max-instances "$UI_MAX_INSTANCES"

UI_URL="$(gcloud run services describe "$UI_SERVICE" --project "$PROJECT_ID" --region "$REGION" --format 'value(status.url)')"
echo "==> Done: $UI_URL"
