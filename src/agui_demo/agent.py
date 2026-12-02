"""LangGraph agent: an LLM node that can call KMB bus tools in a loop."""

from __future__ import annotations

import asyncio
import functools
import itertools
import os
from collections.abc import AsyncIterator, Iterator

from dotenv import load_dotenv
from langchain_core.messages import AIMessageChunk, AnyMessage, HumanMessage, SystemMessage
from langchain_core.outputs import ChatGenerationChunk
from langchain_core.runnables import RunnableConfig
from langchain_ollama import ChatOllama
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph
from langgraph.graph.message import add_messages
from langgraph.prebuilt import ToolNode, tools_condition
from langgraph.types import Command
from typing_extensions import Annotated, NotRequired, TypedDict

from agui_demo import map_state, models
from agui_demo.kmb_api import now_hk
from agui_demo.tools import ALL_TOOLS

load_dotenv()

SYSTEM_PROMPT = """You are a helpful Hong Kong bus assistant for KMB (九巴) and Long Win Bus (龍運) routes.
Current Hong Kong time: {now}.

Use the tools to answer with real data - never guess arrival times or fares.
- Start with search_route to see a route's directions (O/I) and service types.
- If the user doesn't say which direction or stop, look at the route stops and ask, or
  pick the obvious one and say which you chose.
- For "when will the bus arrive", use get_bus_eta (or get_stop_eta for all buses at a stop).
- For "how much", use get_route_fare. It gives the full-journey adult fare; mention that
  boarding mid-route may cost less.
- User's current GPS location: {location}. For "near me" / "nearby" / "from here"
  questions, call find_nearby_stops with these coordinates, then get_stop_eta on the
  nearest stop(s). If the location is unknown, ask the user where they are.
- For a named building, street, estate or area of Hong Kong, use search_address.
  For "near <place>", call search_address first and pass its lat/lon to
  find_nearby_stops.
- A map next to the chat shows what your tools find (routes, stops, places, arrivals);
  you don't need to describe locations in detail. {map}
Reply in {language} by default; if the user writes in another language, reply in that language.
Keep answers concise."""

DEFAULT_LANGUAGE = "Traditional Chinese (Hong Kong Cantonese, 繁體中文)"

# "ag-ui" is where ag-ui-langgraph puts frontend context (e.g. the UI language);
# it isn't a valid identifier, hence the functional TypedDict syntax.
# "map" is shared with the web UI as AG-UI state (see map_state.py).
AgentState = TypedDict(
    "AgentState",
    {
        "messages": Annotated[list[AnyMessage], add_messages],
        "map": NotRequired[Annotated[dict, map_state.merge_map]],
        "ag-ui": NotRequired[dict],
    },
)


def _context(state: AgentState, description: str) -> str | None:
    """A value the web UI sent as AG-UI context (useAgentContext), if any."""
    for item in (state.get("ag-ui") or {}).get("context") or []:
        item = item if isinstance(item, dict) else item.model_dump()
        if item.get("description") == description and item.get("value"):
            return str(item["value"]).strip('"')
    return None


def _split_tool_call_chunk(chunk: ChatGenerationChunk, counter: itertools.count) -> Iterator[ChatGenerationChunk]:
    """Ollama sends each tool call whole (name + args in one chunk). ag-ui-langgraph
    treats a chunk carrying a name as TOOL_CALL_START only, so the args would never be
    streamed as TOOL_CALL_ARGS. Re-emit it as: content, then per call a start chunk
    (name/id) and an args chunk, then the remaining metadata."""
    msg = chunk.message
    if not isinstance(msg, AIMessageChunk) or not msg.tool_call_chunks:
        yield chunk
        return
    if msg.content or msg.additional_kwargs:
        yield ChatGenerationChunk(
            message=AIMessageChunk(content=msg.content, additional_kwargs=msg.additional_kwargs, id=msg.id)
        )
    for tc in msg.tool_call_chunks:
        # Ollama leaves index unset and sends each call in its own chunk; LangChain needs a
        # stream-wide index to merge the two parts back together.
        index = next(counter)
        start = {"name": tc["name"], "id": tc["id"], "args": "", "index": index}
        args = {"name": None, "id": None, "args": tc["args"], "index": index}
        for part in (start, args):
            yield ChatGenerationChunk(message=AIMessageChunk(content="", id=msg.id, tool_call_chunks=[part]))
    yield ChatGenerationChunk(
        message=AIMessageChunk(
            content="",
            id=msg.id,
            response_metadata=msg.response_metadata,
            usage_metadata=msg.usage_metadata,
        ),
        generation_info=chunk.generation_info,
    )


class StreamingChatOllama(ChatOllama):
    """ChatOllama whose tool calls stream as start + args, like OpenAI/Anthropic."""

    def _stream(self, *args, **kwargs) -> Iterator[ChatGenerationChunk]:
        counter = itertools.count()
        for chunk in super()._stream(*args, **kwargs):
            yield from _split_tool_call_chunk(chunk, counter)

    async def _astream(self, *args, **kwargs) -> AsyncIterator[ChatGenerationChunk]:
        counter = itertools.count()
        async for chunk in super()._astream(*args, **kwargs):
            for part in _split_tool_call_chunk(chunk, counter):
                yield part


@functools.cache
def _llm(model: str):
    """A tool-bound chat model per Ollama model name (built once, then reused)."""
    api_key = os.environ.get("OLLAMA_API_KEY")
    return StreamingChatOllama(
        model=model,
        base_url=models.OLLAMA_HOST,
        client_kwargs={"headers": {"Authorization": f"Bearer {api_key}"}} if api_key else {},
        temperature=0,
        # Stream the model's thinking separately (surfaces as AG-UI REASONING_* events).
        reasoning=os.environ.get("OLLAMA_REASONING", "true").lower() == "true",
    ).bind_tools(ALL_TOOLS)


async def agent_node(state: AgentState) -> dict:
    system = SystemMessage(
        SYSTEM_PROMPT.format(
            now=now_hk().strftime("%Y-%m-%d %A %H:%M"),
            language=_context(state, "ui_language") or DEFAULT_LANGUAGE,
            location=_context(state, "user_location") or "unknown",
            map=map_state.describe(state.get("map")),
        )
    )
    # The model picked in the web UI; anything not offered falls back to the default.
    llm = _llm(models.resolve(_context(state, "llm_model")))
    reply = await llm.ainvoke([system, *state["messages"]])
    update: dict = {"messages": [reply]}
    # Map bookkeeping (see map_state.py). The whole map is returned, as in tools_node.
    current = state.get("map") or {}
    changes: dict = {}
    if isinstance(state["messages"][-1], HumanMessage):
        # A new question: its first drawing will start a fresh map.
        changes["question"] = sum(isinstance(m, HumanMessage) for m in state["messages"])
    question = changes.get("question", current.get("question"))
    if not reply.tool_calls and current.get("routes") and current.get("drawn_for") == question:
        # The answer to the question that drew the map: highlight the routes it
        # recommends among those looked up. (A follow-up that drew nothing, like
        # "how much is it?", keeps the highlight.)
        changes["answer_routes"] = map_state.routes_mentioned(current["routes"], reply.text)
    if changes:
        update["map"] = {**current, **changes}
    return update


_tool_node = ToolNode(ALL_TOOLS)


async def tools_node(state: AgentState, config: RunnableConfig) -> dict:
    """Run the requested tools and merge their updates into one dict.

    Tools that draw on the map return Commands, so ToolNode returns a list. ag-ui-langgraph
    only picks up a node's output as new state (and streams it as STATE_SNAPSHOT) when it
    is a dict; as a list, the map would reach the UI only once the whole run finished.
    The whole map is returned (not just the changed layers) because ag-ui-langgraph
    shallow-merges node output into the snapshot it streams, bypassing merge_map."""
    out = await _tool_node.ainvoke(state, config)
    if isinstance(out, dict):
        return out
    update: dict = {"messages": []}
    drawn = None
    for item in out:
        part = item.update if isinstance(item, Command) else item
        update["messages"] += part.get("messages", [])
        if "map" in part:
            drawn = map_state.merge_map(drawn, part["map"])
    if drawn is not None:
        update["map"] = map_state.add_drawing(state.get("map"), drawn)
    return update


def build_graph(checkpointer=None):
    builder = StateGraph(AgentState)
    builder.add_node("agent", agent_node)
    builder.add_node("tools", tools_node)
    builder.add_edge(START, "agent")
    builder.add_conditional_edges("agent", tools_condition, {"tools": "tools", END: END})
    builder.add_edge("tools", "agent")
    return builder.compile(checkpointer=checkpointer)


# Exported for `langgraph dev` (it supplies its own persistence).
graph = build_graph()


def chat() -> None:
    """Simple terminal chat loop with conversation memory."""
    asyncio.run(_chat())


async def _chat() -> None:
    app = build_graph(InMemorySaver())
    config = {"configurable": {"thread_id": "cli"}}
    print("KMB bus assistant - ask about any route (Ctrl+C or 'exit' to quit).")
    while True:
        try:
            question = (await asyncio.to_thread(input, "\nYou: ")).strip()
        except (EOFError, KeyboardInterrupt):
            break
        if question.lower() in {"exit", "quit"}:
            break
        if not question:
            continue
        result = await app.ainvoke({"messages": [("user", question)]}, config)
        print(f"\nBot: {result['messages'][-1].content}")
