# Python Solver — Vercel Functions

Python serverless functions live in `/api` at the project root and are deployed
automatically by Vercel alongside the Next.js app.

## Runtime

| File | Value |
|---|---|
| `.python-version` | `3.12` |
| `requirements.txt` | `ortools==9.15.6755` |

Vercel detects any `*.py` file in `/api` and builds it as a Python Serverless
Function using the `@vercel/python` runtime.

---

## Endpoints

### `GET /api/health`

Liveness check. Returns HTTP 200 with a JSON body.

```http
GET /api/health HTTP/1.1
Host: your-deployment.vercel.app
```

**Response**

```json
{ "ok": true }
```

### `POST /api/health`

Same response as GET — useful for smoke-testing from tools that default to POST.

```http
POST /api/health HTTP/1.1
Host: your-deployment.vercel.app
Content-Length: 0
```

**Response**

```json
{ "ok": true }
```

---

## Endpoints

### `POST /api/solve`

CP-SAT non-overlap placement solver.  Moves rectangles the minimum total
Manhattan distance so that no two overlap and all stay inside the canvas.

**Request**

```json
{
  "canvasW": 1200,
  "canvasH": 800,
  "grid": 8,
  "timeLimitMs": 120,
  "nodes": [
    { "id": "t1", "x": 0,   "y": 0,  "w": 80, "h": 60 },
    { "id": "t2", "x": 40,  "y": 20, "w": 80, "h": 60 },
    { "id": "t3", "x": 200, "y": 100,"w": 80, "h": 60 }
  ]
}
```

| Field | Type | Default | Notes |
|---|---|---|---|
| `canvasW` | number | required | Canvas width in pixels |
| `canvasH` | number | required | Canvas height in pixels |
| `grid` | number | `8` | Snap grid; positions are rounded to multiples of this |
| `timeLimitMs` | number | `120` | Solver budget, clamped to 10–2000 ms |
| `nodes[].id` | string | required | Opaque identifier, echoed back |
| `nodes[].x/y` | number | required | Current top-left position in pixels |
| `nodes[].w/h` | number | required | Size in pixels (treated as fixed) |

**Response**

```json
{
  "solved": true,
  "status": 4,
  "grid": 8,
  "nodes": [
    { "id": "t1", "x": 0,  "y": 0  },
    { "id": "t2", "x": 88, "y": 0  },
    { "id": "t3", "x": 200,"y": 100}
  ]
}
```

| Field | Notes |
|---|---|
| `solved` | `true` if a feasible placement was found |
| `status` | CP-SAT status int: `3` OPTIMAL · `4` FEASIBLE · `2` INFEASIBLE · `0` UNKNOWN |
| `nodes` | Pixel positions; equals original input if `solved = false` |

**curl example**

```bash
curl -X POST https://your-deployment.vercel.app/api/solve \
  -H "Content-Type: application/json" \
  -d '{
    "canvasW": 1200,
    "canvasH": 800,
    "grid": 8,
    "timeLimitMs": 120,
    "nodes": [
      {"id":"t1","x":0,  "y":0,  "w":80,"h":60},
      {"id":"t2","x":40, "y":20, "w":80,"h":60},
      {"id":"t3","x":200,"y":100,"w":80,"h":60}
    ]
  }'
```

With `SOLVER_KEY` auth:

```bash
curl -X POST https://your-deployment.vercel.app/api/solve \
  -H "Content-Type: application/json" \
  -H "x-solver-key: my-secret" \
  -d '{ ... }'
```

---

## Environment Variables

| Variable | Required | Description |
|---|---|---|
| `SOLVER_KEY` | No | If set, every `/api/solve` request must include header `x-solver-key` with this value. Returns 401 otherwise. |

Add variables in **Vercel → Project → Settings → Environment Variables**.

---

## Local development

Vercel CLI can run Python functions locally:

```bash
npm i -g vercel          # install once
vercel dev               # starts both Next.js and Python functions
```

Then call:

```bash
curl http://localhost:3000/api/health
# {"ok": true}
```
