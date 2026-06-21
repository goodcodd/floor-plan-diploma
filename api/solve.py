"""
Vercel Python Serverless Function — POST /api/solve

Solves non-overlap placement for fixed-size rectangles inside a canvas,
minimising the total Manhattan displacement from the original positions.

Request JSON
------------
{
  "canvasW":    number,          -- canvas width  in pixels
  "canvasH":    number,          -- canvas height in pixels
  "grid":       number = 8,      -- snap grid in pixels (discretisation unit)
  "timeLimitMs":number = 120,    -- solver wall-clock budget (clamped 10..2000 ms)
  "nodes": [
    { "id": string, "x": number, "y": number, "w": number, "h": number }
  ]
}

Response JSON
-------------
{
  "solved": boolean,             -- true iff solver found a feasible placement
  "status": number,              -- CpSolverStatus int (0 UNKNOWN 2 INFEASIBLE 4 FEASIBLE 3 OPTIMAL)
  "grid":   number,              -- echo the grid used
  "nodes":  [{ "id": string, "x": number, "y": number }]
                                 -- pixel positions (may equal originals on failure)
}

Auth (optional)
---------------
If env var SOLVER_KEY is set, every request must carry header
  x-solver-key: <value>
otherwise the function returns 401.
"""

from __future__ import annotations

import json
import math
import os
from http.server import BaseHTTPRequestHandler
from typing import Any

from ortools.sat.python import cp_model


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _json_error(code: int, msg: str) -> bytes:
    return json.dumps({"error": msg}).encode()


def _ceil_div(a: int, b: int) -> int:
    return (a + b - 1) // b


# ---------------------------------------------------------------------------
# Solver
# ---------------------------------------------------------------------------

def solve(
    canvas_w: int,
    canvas_h: int,
    grid: int,
    time_limit_ms: float,
    nodes: list[dict[str, Any]],
) -> dict[str, Any]:
    """
    Discretise pixel positions to grid cells, run CP-SAT, return pixel result.

    Cell conversion:  cell = round(px / grid)
    Back to pixels:   px   = cell * grid

    Each node occupies a rectangle [x, x + cw) × [y, y + ch) in cell space
    where cw = ceil(w / grid), ch = ceil(h / grid).  Using ceil ensures the
    cell rectangle is never smaller than the original pixel rectangle.

    Objective: minimise Σ |xi - xi0| + |yi - yi0|  (Manhattan displacement).
    Abs-value is linearised via standard auxiliary variables:
        dx_i >= xi - xi0,  dx_i >= xi0 - xi,  dx_i >= 0
    """

    n = len(nodes)
    if n == 0:
        return {"solved": True, "status": 3, "grid": grid, "nodes": []}

    # ── Clamp time limit ────────────────────────────────────────────────────
    time_limit_s = max(0.01, min(2.0, time_limit_ms / 1000.0))

    # ── Discretise ──────────────────────────────────────────────────────────
    # Canvas bounds in cells
    cw_canvas = _ceil_div(canvas_w, grid)
    ch_canvas = _ceil_div(canvas_h, grid)

    ids: list[str] = []
    x0s: list[int] = []   # origin cell x
    y0s: list[int] = []   # origin cell y
    cws: list[int] = []   # cell width
    chs: list[int] = []   # cell height

    for nd in nodes:
        ids.append(str(nd["id"]))
        x0s.append(round(nd["x"] / grid))
        y0s.append(round(nd["y"] / grid))
        cws.append(max(1, math.ceil(nd["w"] / grid)))
        chs.append(max(1, math.ceil(nd["h"] / grid)))

    # ── Model ───────────────────────────────────────────────────────────────
    model = cp_model.CpModel()

    xs: list[cp_model.IntVar] = []
    ys: list[cp_model.IntVar] = []
    x_intervals: list[cp_model.IntervalVar] = []
    y_intervals: list[cp_model.IntervalVar] = []

    for i in range(n):
        max_x = max(0, cw_canvas - cws[i])
        max_y = max(0, ch_canvas - chs[i])

        xi = model.new_int_var(0, max_x, f"x_{i}")
        yi = model.new_int_var(0, max_y, f"y_{i}")

        # Fixed-size intervals (size is a constant, not a variable)
        ix = model.new_fixed_size_interval_var(xi, cws[i], f"ix_{i}")
        iy = model.new_fixed_size_interval_var(yi, chs[i], f"iy_{i}")

        xs.append(xi)
        ys.append(yi)
        x_intervals.append(ix)
        y_intervals.append(iy)

    # Non-overlap
    model.add_no_overlap_2d(x_intervals, y_intervals)

    # Objective: minimise Σ |xi - xi0| + |yi - yi0|
    # Linearise abs: dx_i = |xi - xi0|  via  dx_i >= xi - xi0, dx_i >= xi0 - xi
    obj_terms: list[cp_model.LinearExprT] = []

    for i in range(n):
        max_x = max(0, cw_canvas - cws[i])
        max_y = max(0, ch_canvas - chs[i])
        # Clamp origin to feasible domain so the abs-bound is tight
        ox = max(0, min(x0s[i], max_x))
        oy = max(0, min(y0s[i], max_y))

        dx = model.new_int_var(0, max(max_x, ox), f"dx_{i}")
        dy = model.new_int_var(0, max(max_y, oy), f"dy_{i}")

        model.add(dx >= xs[i] - ox)
        model.add(dx >= ox - xs[i])
        model.add(dy >= ys[i] - oy)
        model.add(dy >= oy - ys[i])

        obj_terms.append(dx)
        obj_terms.append(dy)

    model.minimize(sum(obj_terms))

    # ── Solve ────────────────────────────────────────────────────────────────
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = time_limit_s

    status = solver.solve(model)

    feasible = status in (cp_model.FEASIBLE, cp_model.OPTIMAL)

    # ── Build response ───────────────────────────────────────────────────────
    result_nodes: list[dict[str, Any]] = []
    for i, nd in enumerate(nodes):
        if feasible:
            px = solver.value(xs[i]) * grid
            py = solver.value(ys[i]) * grid
        else:
            # Fallback: return original positions unchanged
            px = int(nd["x"])
            py = int(nd["y"])
        result_nodes.append({"id": ids[i], "x": px, "y": py})

    return {
        "solved": feasible,
        "status": int(status),
        "grid": grid,
        "nodes": result_nodes,
    }


# ---------------------------------------------------------------------------
# HTTP handler
# ---------------------------------------------------------------------------

class handler(BaseHTTPRequestHandler):

    # Suppress default request logging to keep Vercel function logs clean.
    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        pass

    def _send_json(self, code: int, body: bytes) -> None:
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self) -> None:
        # ── Optional auth ───────────────────────────────────────────────────
        required_key = os.environ.get("SOLVER_KEY", "")
        if required_key:
            provided = self.headers.get("x-solver-key", "")
            if provided != required_key:
                self._send_json(401, _json_error(401, "Unauthorized"))
                return

        # ── Parse body ──────────────────────────────────────────────────────
        length = int(self.headers.get("Content-Length", 0))
        raw = self.rfile.read(length) if length > 0 else b"{}"

        try:
            payload = json.loads(raw)
        except json.JSONDecodeError as exc:
            self._send_json(400, _json_error(400, f"Invalid JSON: {exc}"))
            return

        # ── Validate required fields ─────────────────────────────────────────
        try:
            canvas_w = int(payload["canvasW"])
            canvas_h = int(payload["canvasH"])
            nodes_raw: list[dict[str, Any]] = list(payload["nodes"])
        except (KeyError, TypeError, ValueError) as exc:
            self._send_json(400, _json_error(400, f"Missing or invalid field: {exc}"))
            return

        if canvas_w <= 0 or canvas_h <= 0:
            self._send_json(400, _json_error(400, "canvasW and canvasH must be > 0"))
            return

        grid = max(1, int(payload.get("grid", 8)))
        time_limit_ms = float(payload.get("timeLimitMs", 120))

        # Validate node schema
        validated_nodes: list[dict[str, Any]] = []
        for idx, nd in enumerate(nodes_raw):
            try:
                validated_nodes.append({
                    "id": nd["id"],
                    "x": float(nd["x"]),
                    "y": float(nd["y"]),
                    "w": float(nd["w"]),
                    "h": float(nd["h"]),
                })
            except (KeyError, TypeError, ValueError) as exc:
                self._send_json(
                    400,
                    _json_error(400, f"nodes[{idx}] invalid: {exc}"),
                )
                return

        # ── Run solver ───────────────────────────────────────────────────────
        try:
            result = solve(canvas_w, canvas_h, grid, time_limit_ms, validated_nodes)
        except Exception as exc:  # noqa: BLE001
            self._send_json(500, _json_error(500, f"Solver error: {exc}"))
            return

        self._send_json(200, json.dumps(result).encode())

    def do_GET(self) -> None:
        self._send_json(405, _json_error(405, "Method Not Allowed — use POST"))
