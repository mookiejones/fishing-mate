"""FastAPI REST + WebSocket surface for Helm, sim inspector, and config."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel, Field

from fishing_mate.daemon.config import LocalConfig, load_config
from fishing_mate.daemon.runtime import Runtime, SafetyError, camera_preview_svg


class SteerBody(BaseModel):
    direction: str


class CommandBody(BaseModel):
    name: str


class EnvironmentBody(BaseModel):
    wind_speed_mps: float | None = None
    wind_from_deg: float | None = None
    current_speed_mps: float | None = None
    current_to_deg: float | None = None


class PowerPoleBody(BaseModel):
    action: str | None = None
    angle_deg: float | None = None


class OverrideBody(BaseModel):
    enabled: bool


class RecorderBody(BaseModel):
    enabled: bool


class LinkLossBody(BaseModel):
    lost: bool = True


class ConfigPatch(BaseModel):
    mode: str | None = None
    device: str | None = None
    mac: str | None = None
    channel: int | None = None
    signalk: dict[str, Any] | None = None
    timeouts: dict[str, Any] | None = None
    cameras: list[dict[str, Any]] | None = None
    power_pole: dict[str, Any] | None = None
    recorder: dict[str, Any] | None = None
    interlock: dict[str, Any] | None = None


def _http_error(exc: Exception) -> HTTPException:
    if isinstance(exc, SafetyError):
        return HTTPException(status_code=409, detail=str(exc))
    return HTTPException(status_code=400, detail=str(exc))


def create_app(runtime: Runtime | None = None, *, config: LocalConfig | None = None) -> FastAPI:
    owned = runtime is None
    rt = runtime or Runtime(config=config or load_config())

    @asynccontextmanager
    async def lifespan(_app: FastAPI) -> AsyncIterator[None]:
        if owned:
            rt.start()
        try:
            yield
        finally:
            if owned:
                rt.stop()

    app = FastAPI(title="Fishing Mate", version="0.2.0", lifespan=lifespan)
    app.state.runtime = rt
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/api/health")
    def health() -> dict[str, Any]:
        return {"ok": True, "armed": rt.armed, "mock": rt.mock}

    @app.get("/api/state")
    def state() -> dict[str, Any]:
        return rt.snapshot()

    @app.get("/api/ipilot/activity")
    def ipilot_activity() -> dict[str, Any]:
        """Non-blocking i-Pilot busy flags for the read-only LiTime poller."""
        return rt.ipilot_activity()

    @app.get("/api/inspector")
    def inspector() -> dict[str, Any]:
        return {"events": rt.bus.recent()}

    @app.post("/api/arm")
    def arm() -> dict[str, Any]:
        try:
            return rt.arm()
        except Exception as exc:
            raise _http_error(exc) from exc

    @app.post("/api/disarm")
    def disarm() -> dict[str, Any]:
        return rt.disarm()

    @app.post("/api/estop")
    def estop() -> dict[str, Any]:
        return rt.estop()

    @app.post("/api/estop/clear")
    def clear_estop() -> dict[str, Any]:
        return rt.clear_estop()

    @app.post("/api/steer")
    def steer(body: SteerBody) -> dict[str, Any]:
        try:
            return rt.steer(body.direction)
        except Exception as exc:
            raise _http_error(exc) from exc

    @app.post("/api/steer/heartbeat")
    def heartbeat() -> dict[str, Any]:
        try:
            return rt.steer_heartbeat()
        except Exception as exc:
            raise _http_error(exc) from exc

    @app.post("/api/steer/release")
    def release() -> dict[str, Any]:
        return rt.steer_release()

    @app.post("/api/motor")
    def motor(body: CommandBody) -> dict[str, Any]:
        try:
            return rt.motor_command(body.name)
        except Exception as exc:
            raise _http_error(exc) from exc

    @app.post("/api/powerpole")
    def powerpole(body: PowerPoleBody) -> dict[str, Any]:
        try:
            return rt.set_power_pole(angle_deg=body.angle_deg, action=body.action)
        except Exception as exc:
            raise _http_error(exc) from exc

    @app.post("/api/interlock/override")
    def override(body: OverrideBody) -> dict[str, Any]:
        return rt.set_soft_lock_override(body.enabled)

    @app.post("/api/sim/environment")
    def environment(body: EnvironmentBody) -> dict[str, Any]:
        patch = {k: v for k, v in body.model_dump().items() if v is not None}
        return rt.set_environment(**patch)

    @app.post("/api/sim/remote-override")
    def remote_override() -> dict[str, Any]:
        return rt.simulate_remote_override()

    @app.post("/api/sim/link-loss")
    def link_loss(body: LinkLossBody) -> dict[str, Any]:
        try:
            return rt.simulate_link_loss(body.lost)
        except Exception as exc:
            raise _http_error(exc) from exc

    @app.get("/api/config")
    def get_config() -> dict[str, Any]:
        return rt.config.public_dict()

    @app.put("/api/config")
    def put_config(body: ConfigPatch) -> dict[str, Any]:
        try:
            patch = {k: v for k, v in body.model_dump().items() if v is not None}
            return rt.update_config(patch)
        except Exception as exc:
            raise _http_error(exc) from exc

    @app.post("/api/recorder")
    def recorder(body: RecorderBody) -> dict[str, Any]:
        return rt.recorder_set(body.enabled)

    @app.get("/api/cameras/preview")
    def camera_preview(
        role: str = "port-environment",
        pivot_x: float | None = None,
        pivot_y: float | None = None,
        roi_x: float | None = None,
        roi_y: float | None = None,
        roi_w: float | None = None,
        roi_h: float | None = None,
    ) -> Response:
        angle = float(rt.snapshot()["power_pole"]["angle_deg"])
        preview_config = rt.config
        if any(v is not None for v in (pivot_x, pivot_y, roi_x, roi_y, roi_w, roi_h)):
            from copy import deepcopy

            from fishing_mate.daemon.config import LocalConfig

            data = deepcopy(rt.config.data)
            pole = data.setdefault("power_pole", {})
            pivot = pole.setdefault("pivot", {})
            roi = pole.setdefault("roi", {})
            if pivot_x is not None:
                pivot["x"] = pivot_x
            if pivot_y is not None:
                pivot["y"] = pivot_y
            if roi_x is not None:
                roi["x"] = roi_x
            if roi_y is not None:
                roi["y"] = roi_y
            if roi_w is not None:
                roi["w"] = roi_w
            if roi_h is not None:
                roi["h"] = roi_h
            preview_config = LocalConfig(data=data, path=rt.config.path)
        svg = camera_preview_svg(preview_config, angle)
        return Response(content=svg, media_type="image/svg+xml")

    async def _pump_state(ws: WebSocket) -> None:
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=8)
        loop = asyncio.get_running_loop()

        def on_state(snapshot: dict[str, Any]) -> None:
            def _put() -> None:
                if queue.full():
                    try:
                        queue.get_nowait()
                    except asyncio.QueueEmpty:
                        pass
                queue.put_nowait(snapshot)

            loop.call_soon_threadsafe(_put)

        rt.subscribe_state(on_state)
        try:
            await ws.send_json({"type": "state", "state": rt.snapshot()})
            while True:
                try:
                    snapshot = await asyncio.wait_for(queue.get(), timeout=0.5)
                    await ws.send_json({"type": "state", "state": snapshot})
                except TimeoutError:
                    await ws.send_json({"type": "state", "state": rt.snapshot()})
        finally:
            rt.unsubscribe_state(on_state)

    @app.websocket("/ws/helm")
    async def helm_ws(ws: WebSocket) -> None:
        await ws.accept()
        pump = asyncio.create_task(_pump_state(ws))
        try:
            while True:
                message = await ws.receive_json()
                kind = str(message.get("type") or "")
                try:
                    if kind == "arm":
                        rt.arm()
                    elif kind == "disarm":
                        rt.disarm()
                    elif kind == "estop":
                        rt.estop()
                    elif kind == "steer":
                        rt.steer(str(message.get("direction") or ""))
                    elif kind == "heartbeat":
                        rt.steer_heartbeat()
                    elif kind == "release":
                        rt.steer_release()
                    elif kind == "motor":
                        rt.motor_command(str(message.get("name") or ""))
                    elif kind == "powerpole":
                        rt.set_power_pole(
                            action=message.get("action"),
                            angle_deg=message.get("angle_deg"),
                        )
                    await ws.send_json({"type": "ack", "state": rt.snapshot()})
                except Exception as exc:
                    await ws.send_json({"type": "error", "detail": str(exc), "state": rt.snapshot()})
        except WebSocketDisconnect:
            try:
                rt.steer_release()
            except Exception:
                pass
        finally:
            pump.cancel()

    @app.websocket("/ws/inspector")
    async def inspector_ws(ws: WebSocket) -> None:
        await ws.accept()
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=200)
        loop = asyncio.get_running_loop()

        def on_event(event: dict[str, Any]) -> None:
            def _put() -> None:
                if queue.full():
                    try:
                        queue.get_nowait()
                    except asyncio.QueueEmpty:
                        pass
                queue.put_nowait(event)

            loop.call_soon_threadsafe(_put)

        rt.bus.subscribe(on_event)
        try:
            await ws.send_json({"type": "hello", "events": rt.bus.recent()})
            while True:
                event = await queue.get()
                await ws.send_json(event)
        except WebSocketDisconnect:
            pass
        finally:
            rt.bus.unsubscribe(on_event)

    return app
