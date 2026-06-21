"""
Vercel Python Serverless Function — GET /api/health  POST /api/health

Returns {"ok": true} for any supported method.
Vercel invokes the `handler` class directly via the BaseHTTPRequestHandler protocol.
"""

import json
from http.server import BaseHTTPRequestHandler


BODY = json.dumps({"ok": True}).encode()


class handler(BaseHTTPRequestHandler):
    def _respond(self) -> None:
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(BODY)))
        self.end_headers()
        self.wfile.write(BODY)

    def do_GET(self) -> None:
        self._respond()

    def do_POST(self) -> None:
        self._respond()
