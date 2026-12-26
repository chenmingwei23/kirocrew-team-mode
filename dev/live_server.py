"""DEV ONLY: the Team Mode page's preview build on the app's real backend, outside Kiro Crew.

Serves ``ui-src/preview/dist`` and every ``/api/apps/team-mode/*`` route from
``teamapp.hooks.register_routes`` with a stand-in ctx (the owner check passes: loopback only,
for one person's own screenshots). The routes run the real code against real Kiro Files with
the ``kiro-files`` sign-in of whoever starts this. Open
``http://127.0.0.1:<port>/index.html?fixture=live``.

usage: python3 dev/live_server.py <data dir> [port]
"""

from __future__ import annotations

import asyncio
import sys
from pathlib import Path

from aiohttp import web

APP = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(APP))

from teamapp import hooks  # noqa: E402


class Ctx:
    def __init__(self, data_dir: Path):
        self.data_dir = data_dir

    async def require_owner(self, request, op):
        return None  # dev only: bound to 127.0.0.1, one person's own machine


def main() -> None:
    data = Path(sys.argv[1]).resolve()
    port = int(sys.argv[2]) if len(sys.argv) > 2 else 4795
    data.mkdir(parents=True, exist_ok=True)
    ctx = Ctx(data)
    app = web.Application()
    for r in hooks.register_routes(ctx):
        async def handler(request, r=r):
            return await r.handler(request, ctx)
        app.router.add_route(r.method, "/api/apps/team-mode" + r.path, handler)
    dist = APP / "ui-src" / "preview" / "dist"
    app.router.add_static("/", dist, show_index=False)
    web.run_app(app, host="127.0.0.1", port=port, print=lambda *_: print(f"live on 127.0.0.1:{port}", flush=True))


if __name__ == "__main__":
    asyncio.set_event_loop(asyncio.new_event_loop())
    main()
