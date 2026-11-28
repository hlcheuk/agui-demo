# Deploying to Google Cloud (Cloud Run)

Two Cloud Run services in `asia-east2` (Hong Kong):

```
Browser ──HTTPS──▶ kmb-ui (public)            Next.js + CopilotKit runtime   ui/Dockerfile
                     │  Google ID token
                     ▼
                   kmb-agent (private)        FastAPI + LangGraph agent      Dockerfile
                     │  OLLAMA_API_KEY from Secret Manager
                     ▼
                   Ollama Cloud · KMB ETA API · TD fares
```

- **kmb-agent** is not publicly reachable (`--no-allow-unauthenticated`). Only the
  `kmb-ui` service account has `roles/run.invoker` on it; the UI fetches an ID token
  from the metadata server and sends it on every call (`AGENT_AUDIENCE`, see
  `ui/src/app/api/copilotkit/[[...slug]]/route.ts`).
- **The Ollama key** lives in Secret Manager and only the `kmb-agent` service account
  can read it. It never goes into an image or the UI.
- **GPS** works because Cloud Run serves HTTPS (browsers only allow location on HTTPS).

## Prerequisites

- `gcloud` logged in (`gcloud auth login`) with a project selected
  (`gcloud config set project <id>`) and billing enabled.
- Permission to enable APIs, create service accounts, secrets and Cloud Run services
  (Owner or Editor + Security Admin is simplest).
- Run the scripts from Git Bash, WSL, macOS or Linux (`bash`).

## 1. One-time setup

```bash
./deploy/setup.sh
```

Enables Cloud Run, Cloud Build, Artifact Registry and Secret Manager, creates the
`kmb-assistant` image repository, the `kmb-agent` / `kmb-ui` service accounts and the
`ollama-api-key` secret (prompts for the key, input hidden). Safe to re-run; run it
again to rotate the key.

> If the build in step 2 fails with a permission error pushing images, grant the Cloud
> Build service account (in new projects: the Compute Engine default service account)
> `roles/artifactregistry.writer` and `roles/logging.logWriter`.

## 2. Build and deploy

```bash
./deploy/deploy.sh
```

1. Uploads the source (filtered by `.gcloudignore`) and builds both images on Cloud
   Build (`deploy/cloudbuild.yaml`), tagged with a timestamp.
2. Deploys `kmb-agent`, then lets `kmb-ui` invoke it.
3. Deploys `kmb-ui` pointing at the agent and prints its URL.

Redeploy an existing build without rebuilding: `SKIP_BUILD=1 TAG=<tag> ./deploy/deploy.sh`.

> **First deploy:** the UI's permission to call the agent can take a few minutes to
> take effect. Until then questions get no answer, and the agent's logs show
> `403 … lacks run.routes.invoke`. Wait a few minutes and reload; nothing needs fixing.

## Settings

All in `deploy/config.sh`; override with environment variables, e.g.
`REGION=asia-east1 OLLAMA_MODEL=gpt-oss:120b ./deploy/deploy.sh`.

| Variable | Default | |
|---|---|---|
| `PROJECT_ID` | current gcloud project | |
| `REGION` | `asia-east2` | Hong Kong |
| `OLLAMA_MODEL` | `deepseek-v4.1-flash` | default model in the picker |
| `LLM_MODELS` | *(all)* | comma-separated models users may pick, e.g. `glm-5.3-flash,gpt-oss:120b`; limit it to cap cost |
| `AGENT_MAX_INSTANCES` | `1` | see limitations |
| `UI_MAX_INSTANCES` | `3` | |

Both services scale to zero when idle (`--min-instances 0`), so the first request after
a quiet period takes a few seconds longer (the agent also preloads route/stop/fare data
on startup). Set `--min-instances 1` on `kmb-agent` to avoid that, at extra cost.

## Limitations

- **Conversation memory is per instance.** The agent uses LangGraph's `InMemorySaver`,
  so history is lost when an instance restarts or scales to zero, and would be split
  across instances; hence `AGENT_MAX_INSTANCES=1`. One instance handles 40 concurrent
  chats. To scale out, switch to a shared checkpointer such as
  `langgraph-checkpoint-postgres` on Cloud SQL and raise the limit.
- **CopilotKit's `InMemoryAgentRunner`** in the UI also keeps run state in memory;
  `kmb-ui` uses session affinity so a browser keeps talking to the same instance.
- **Cost controls:** the UI is public. Consider Cloud Armor rate limiting or putting it
  behind IAP if you don't want anyone with the URL spending your Ollama quota.

## Clean up

```bash
gcloud run services delete kmb-ui kmb-agent --region asia-east2
gcloud artifacts repositories delete kmb-assistant --location asia-east2
gcloud secrets delete ollama-api-key
gcloud iam service-accounts delete kmb-agent@<project>.iam.gserviceaccount.com
gcloud iam service-accounts delete kmb-ui@<project>.iam.gserviceaccount.com
```
