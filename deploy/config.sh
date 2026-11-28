# Shared settings for setup.sh and deploy.sh. Override any of them with an
# environment variable, e.g.  PROJECT_ID=my-project REGION=asia-east1 ./deploy/deploy.sh

PROJECT_ID="${PROJECT_ID:-$(gcloud config get-value project 2>/dev/null)}"
REGION="${REGION:-asia-east2}"            # Hong Kong
REPO="${REPO:-kmb-assistant}"             # Artifact Registry repository

AGENT_SERVICE="${AGENT_SERVICE:-kmb-agent}"
UI_SERVICE="${UI_SERVICE:-kmb-ui}"
AGENT_SA="${AGENT_SA:-kmb-agent}"         # service account names (before the @)
UI_SA="${UI_SA:-kmb-ui}"

SECRET_NAME="${SECRET_NAME:-ollama-api-key}"
OLLAMA_MODEL="${OLLAMA_MODEL:-deepseek-v4.1-flash}"  # default model in the picker
# Models users may pick (comma-separated ids from src/agui_demo/models.py).
# Empty = every catalog model the API key can use. Limit it to cap cost.
LLM_MODELS="${LLM_MODELS:-}"

# Conversations live in the agent's memory (InMemorySaver), so one instance keeps
# them consistent. See deploy/README.md before raising this.
AGENT_MAX_INSTANCES="${AGENT_MAX_INSTANCES:-1}"
UI_MAX_INSTANCES="${UI_MAX_INSTANCES:-3}"

if [[ -z "$PROJECT_ID" ]]; then
  echo "Set PROJECT_ID or run: gcloud config set project <id>" >&2
  exit 1
fi

AGENT_SA_EMAIL="${AGENT_SA}@${PROJECT_ID}.iam.gserviceaccount.com"
UI_SA_EMAIL="${UI_SA}@${PROJECT_ID}.iam.gserviceaccount.com"
IMAGE_BASE="${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO}"
