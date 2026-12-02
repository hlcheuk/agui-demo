# Architecture

The app has two processes (see the [main README](../README.md#web-ui-ag-ui--copilotkit)):

- **Frontend** (`ui/`) — Next.js + CopilotKit. `useRenderTool` in `ui/src/components/BusAssistant.tsx`
  turns tool results into cards; a Leaflet map beside the chat renders the agent's
  shared state ([Shared map state](#shared-map-state-ag-ui-state-sync)).
- **Agent server** (`src/agui_demo/`) — FastAPI exposing the LangGraph agent over
  [AG-UI](https://docs.ag-ui.com/) SSE.

```
Browser → Next.js /api/copilotkit (CopilotRuntime + LangGraphHttpAgent)
        → FastAPI ag-ui-langgraph endpoint (/agent/kmb_bus)
        → LangGraph agent (agent ⇄ tools loop)
        → KMB / LWB ETA API, TD routes & fares, HK Address Lookup Service
```

## LangGraph graph

Generated with LangGraph's built-in renderer — `build_graph().get_graph().draw_mermaid()`
(the graph is built in `src/agui_demo/agent.py`, `build_graph`):

```mermaid
---
config:
  flowchart:
    curve: linear
---
graph TD;
	__start__([<p>__start__</p>]):::first
	agent(agent)
	tools(tools)
	__end__([<p>__end__</p>]):::last
	__start__ --> agent;
	agent -.-> __end__;
	agent -.-> tools;
	tools --> agent;
	classDef default fill:#f2f0ff,line-height:1.2
	classDef first fill-opacity:0
	classDef last fill:#bfb6fc
```

A classic **ReAct loop**:

- **`__start__ → agent`** — `agent_node` builds a `SystemMessage` from the current HK
  time plus AG-UI context (UI language, GPS location, model chosen in the web UI), then
  calls the Ollama model with all 8 tools bound.
- **`agent -. tools_condition .-> tools`** — the dotted conditional edge is taken only
  when the AI message contains `tool_calls`. Otherwise `agent -.-> __end__` and the
  reply is the user-facing answer.
- **`tools → agent`** — `tools_node` runs the requested tools (`search_route`,
  `get_route_stops`, `get_bus_eta`, `find_stops`, `find_nearby_stops`, `get_stop_eta`,
  `get_route_fare`, `search_address`) through a `ToolNode` and appends `ToolMessage`s,
  looping until the model answers without tool calls. It wraps `ToolNode` to merge the
  tools' map updates into one dict (see [why](#gotchas-ag-ui-langgraph-state-snapshots)).

### State

`AgentState` (`agent.py`) carries:

- `messages` — annotated with `add_messages`, so LLM and tool messages accumulate.
- `"ag-ui"` — where `ag-ui-langgraph` puts frontend context (`useAgentContext` in the
  UI): `ui_language`, `user_location`, `llm_model`. Read via `_context()` in
  `agent_node`; unknown model names fall back to the default.
- `map` — the map shared with the UI (below). Reducer `merge_map` in `map_state.py`.

### Persistence

`server.py` compiles the graph with `InMemorySaver`, keyed by `thread_id` — the
checkpointer is what gives the AG-UI endpoint per-thread conversation memory. It is
per-process: replicas (or a restart) do not share history; `deploy/README.md` notes the
implications for Cloud Run.

## Shared map state (AG-UI state sync)

The map is the same data seen from both sides: `state["map"]` in the graph, `agent.state.map`
in the browser. Nothing map-specific is sent over the wire besides AG-UI's own state events.

```
agent → UI   tool returns Command(update={"map": {...}})  →  graph state
             →  ag-ui-langgraph STATE_SNAPSHOT  →  useAgent(OnStateChanged)  →  BusMap
UI → agent   click a stop  →  agent.setState({... map.selected_stop})
             →  RunAgentInput.state on the next message  →  graph state  →  system prompt
```

Layers (`src/agui_demo/map_state.py`, typed in `ui/src/lib/map-state.ts`). Each one the
tools draw is a collection keyed by id, so one question can show several of each, e.g. a
journey: a pin at both ends, a search circle around each, every route looked up.

| Layer | Written by | Drawn as |
|---|---|---|
| `routes` | `get_route_stops`, `get_bus_eta` | a line per route, own colour, plus a legend; unrecommended ones hidden |
| `stops` | `find_stops`, `find_nearby_stops` | stop markers (only on shown routes, if any) |
| `areas` | `find_nearby_stops` | dashed search circles (only when no routes) |
| `places` | `search_address` | pins with labels |
| `arrivals` | `get_bus_eta`, `get_stop_eta` | ETA badge per stop, ETAs in its popup |
| `selected_stop` | the UI (stop click) | dark ring + "Selected stop" chip |

- **Per question:** everything drawn while answering one question adds up (`merge_map`
  merges layers item by item, also across parallel tool calls). `agent_node` numbers
  each new question (`question`); the first drawing for it starts a fresh map
  (`add_drawing`, called by `tools_node`, which records `drawn_for`). A follow-up that
  draws nothing ("how much is it?") leaves the map as it is.
- **Recommended vs. looked-up routes:** the agent often looks up candidates it then
  rejects. When it answers the question that drew the map, `agent_node` stores the drawn
  route numbers its answer mentions in `answer_routes`.
- **What is drawn** (`visibleMap` in `ui/src/lib/map-state.ts`): the state keeps
  everything; the UI draws a view of it. Once routes are on the map they are the
  subject: routes the answer didn't recommend are hidden (the legend's "show other
  routes" adds them back as dashed lines), and only stops those routes pass are shown,
  so nearby-stop results, their search circles and badges elsewhere are hidden, and
  ETA badges list only those routes. Place pins stay. Without routes ("buses near me")
  everything is drawn. Recommended routes get the first colours (KMB red first).
- The LLM still sees only the tools' text; `map_state.describe()` adds one line to the
  system prompt saying what's on the map and which stop the user selected, so "here"
  means that stop. The stop popup's buttons send such a question
  (`agent.addMessage` + `copilotkit.runAgent` in `MapPanel.tsx`).
- Tiles: Lands Department basemap + labels in the UI language (free, no key).

### Gotchas: ag-ui-langgraph state snapshots

Found by watching the event stream (ag-ui-langgraph 0.0.48):

- Mid-run `STATE_SNAPSHOT`s are built from each node's **output**, and only when it is a
  dict. `ToolNode` returns a *list* when tools return `Command`s, so the map would reach
  the UI only with the final snapshot, after the answer is written. `tools_node` merges
  the Commands into one dict so the map updates as soon as the tools finish.
- That output is shallow-merged into the snapshot, bypassing the `merge_map` reducer: a
  node returning `{"map": {"arrivals": ...}}` would briefly wipe the other layers in the
  UI. Nodes therefore return the **whole** map (harmless under the reducer). Starting a
  fresh map sets every layer explicitly (None if empty): a layer left out would survive
  both merges.

## Gotcha: Ollama tool-call streaming

`StreamingChatOllama` (`agent.py`) is required for AG-UI, not a nicety. Ollama sends each
tool call as a single chunk (name + args together), but `ag-ui-langgraph` treats a chunk
carrying a name as `TOOL_CALL_START` only — args would never stream as
`TOOL_CALL_ARGS`, so the UI would show tool calls with no arguments. The wrapper splits
each chunk into separate start/args chunks and re-indexes them (`itertools.count`) so
LangChain merges them back together. If you swap the model backend, re-test tool-call
rendering in the UI before removing it.

The same class also enables `reasoning=True`, which surfaces the model's thinking as
AG-UI `REASONING_*` events in the UI.

## Regenerating the diagram

```bash
uv run python -c "from agui_demo.agent import build_graph; print(build_graph().get_graph().draw_mermaid())"
```

Variants: `.print_ascii()` for ASCII art; `.draw_mermaid_png()` to render an image
(via mermaid.ink — needs network access); pass `xray=True` to `get_graph()` to also show
subgraph internals once you add nested graphs.
