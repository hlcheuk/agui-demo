# agui-demo — KMB bus assistant

A LangGraph agent that answers questions about KMB / Long Win bus routes using live
government open data:

- **Real-time ETA** — [KMB/LWB ETA API](https://data.gov.hk/tc-data/dataset/hk-td-tis_21-etakmb)
- **Fares & journey time** — [TD routes and fares](https://data.gov.hk/en-data/dataset/hk-td-tis_23-routes-fares-xml) (`ROUTE_BUS.xml`)

## Setup

`.env`:

```
OLLAMA_API_KEY=...
# optional
OLLAMA_MODEL=deepseek-v4.1-flash
OLLAMA_HOST=https://ollama.com
```

### Web UI (AG-UI + CopilotKit)

Two terminals:

```
# 1. Agent server (AG-UI over SSE) -> http://localhost:8000/agent/kmb_bus
uv sync
uv run agui-server

# 2. Next.js frontend -> http://localhost:3000
cd ui
npm install
npm run dev
```

Browser → Next.js `/api/copilotkit` (CopilotRuntime + `LangGraphHttpAgent`) → FastAPI
`ag-ui-langgraph` endpoint → LangGraph agent. ETA and fare tool results render as cards
(`useRenderTool` in `ui/src/components/BusAssistant.tsx`). Set `AGENT_URL` if the agent runs elsewhere.

A live map beside the chat shows routes, nearby stops, searched places and ETAs as the
agent finds them, using AG-UI shared state; click a stop and "here" means that stop in
the next question. See [Shared map state](docs/architecture.md#shared-map-state-ag-ui-state-sync).

### Terminal chat

```
uv run agui-demo
```

See [docs/](docs/README.md) for system architecture (incl. the LangGraph graph diagram).

## Layout

- `src/agui_demo/kmb_api.py` — HTTP client + cached static data (routes, stops, fares)
- `src/agui_demo/als_api.py` — Address Lookup Service client (HK buildings/streets/regions)
- `src/agui_demo/tools.py` — tools: `search_route`, `get_route_stops`, `get_bus_eta`,
  `find_stops`, `find_nearby_stops`, `get_stop_eta`, `get_route_fare`, `search_address`
- `src/agui_demo/map_state.py` — the map shared with the web UI as AG-UI state
- `src/agui_demo/agent.py` — `StateGraph` (agent ⇄ tools loop), exported as `graph`
- `ui/src/components/MapPanel.tsx`, `BusMap.tsx` — the map (Leaflet) reading and writing that state

Note: fares are full-journey adult fares; section fares for boarding mid-route are not included.

## Deploying to Google Cloud

Cloud Run setup (Dockerfiles, Cloud Build, scripts) is ready but not deployed. See [deploy/README.md](deploy/README.md):

```bash
./deploy/setup.sh    # once: APIs, image repo, service accounts, Ollama key secret
./deploy/deploy.sh   # build both images on Cloud Build and deploy to Cloud Run
```
