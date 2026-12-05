#!/usr/bin/env python3
"""Serve a built Twixie site for offline inspection."""
import http.server
import os

PORT = 8080
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "dist")


class StaticHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "application/javascript; charset=utf-8",
        ".mjs": "application/javascript; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".svg": "image/svg+xml",
        ".wasm": "application/wasm",
        ".json": "application/json; charset=utf-8",
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT, **kwargs)


if __name__ == "__main__":
    if not os.path.isdir(ROOT):
        raise SystemExit("Run `npm run build` before serving the static site.")
    print(f"Serving Twixie ({ROOT}) on http://localhost:{PORT}")
    http.server.ThreadingHTTPServer(("127.0.0.1", PORT), StaticHandler).serve_forever()
