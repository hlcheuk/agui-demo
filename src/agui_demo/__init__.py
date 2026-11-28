def main() -> None:
    import sys

    from agui_demo.agent import chat

    # Windows consoles default to a legacy code page; Chinese stop names need UTF-8.
    for stream in (sys.stdout, sys.stdin):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8")
    chat()
