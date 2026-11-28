"""AG-UI server: exposes the bus agent over the AG-UI protocol (SSE) via FastAPI."""

from __future__ import annotations

import asyncio
import logging
import os
from contextlib import asynccontextmanager

import uvicorn
from ag_ui_langgraph import LangGraphAgent, add_langgraph_fastapi_endpoint
from fastapi import FastAPI
from langgraph.checkpoint.memory import InMemorySaver

from agui_demo import kmb_api, models
from agui_demo.agent import build_graph

log = logging.getLogger(__name__)


async def _warm_caches() -> None:
    """Load the route, stop and fare datasets so the first question isn't slow."""
    for loader in (kmb_api.all_routes, kmb_api.all_stops, kmb_api.route_fares, models.offered_models):
        try:
            await asyncio.to_thread(loader)
        except Exception:  # noqa: BLE001 - loaded again on first use
            log.warning("Could not preload %s", loader.__name__, exc_info=True)


@asynccontextmanager
async def lifespan(_: FastAPI):
    warm = asyncio.create_task(_warm_caches())
    yield
    warm.cancel()


app = FastAPI(title="KMB Bus Agent (AG-UI)", lifespan=lifespan)

# ag-ui-langgraph reads/writes thread state, so the graph needs a checkpointer.
# InMemorySaver keeps conversations per instance; see deploy/README.md.
bus_agent = LangGraphAgent(
    name="kmb_bus",
    description="Answers questions about KMB/LWB bus ETAs and fares.",
    graph=build_graph(InMemorySaver()),
)
add_langgraph_fastapi_endpoint(app, bus_agent, "/agent/kmb_bus")


@app.get("/models")
async def list_models() -> dict:
    """Models users can pick in the UI, with prices (US$ per 1M tokens)."""
    return await asyncio.to_thread(models.catalog_json)


@app.get("/health")
def health() -> dict:
    return {"status": "ok"}


def main() -> None:
    uvicorn.run(app, host="0.0.0.0", port=int(os.getenv("PORT", "8000")))
