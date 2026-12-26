"""Error responses for the public data API (/api/v1).

Every /api/v1 error has the same body, so a client can branch on `code`
and show `message` and `hint` to a person:

    {
      "detail": "Invalid, revoked or expired API key",        # same as message
      "error": {
        "status": 401,
        "code": "invalid_api_key",
        "message": "Invalid, revoked or expired API key",
        "hint": "Check the key, or create a new one under API Access.",
        "docs": "https://.../api-reference.html#errors",
        "request_id": "3f9c0d6e2b7a41c8",
        "errors": [ { "parameter": "...", "message": "...", "value": "..." } ]  # 422 only
      }
    }

`detail` stays a plain string so code written for the old shape keeps
working. Other paths (the dashboard's own API) keep FastAPI's default bodies.
"""
import logging
import uuid

from fastapi import FastAPI, HTTPException, Request
from fastapi.exception_handlers import http_exception_handler, request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, PlainTextResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.config import settings

logger = logging.getLogger("api_access")

API_PREFIX = "/api/v1"
ENDPOINTS = "/api/v1/sensor-readings, /api/v1/mosquito-events, /api/v1/devices, /api/v1/clusters, /api/v1/export"


class ApiError(HTTPException):
    """An HTTPException that also carries a stable code and a hint.

    `detail` is the plain message, so outside /api/v1 (e.g. the login rate
    limit, which shares check_rate_limit) the default handler shows it as before.
    """

    def __init__(self, status_code: int, code: str, message: str, hint: str | None = None,
                 headers: dict | None = None, anchor: str = "errors"):
        super().__init__(status_code=status_code, detail=message, headers=headers)
        self.code, self.hint, self.anchor = code, hint, anchor


def _docs_url(anchor: str) -> str:
    # The reference page is served by the dashboard; production's origin is
    # the last CORS origin (same choice as the password-reset link).
    origins = [o.strip() for o in settings.CORS_ORIGINS.split(",") if o.strip()]
    base = origins[-1] if origins else ""
    return f"{base}/api-reference.html#{anchor}"


# Default code/hint per status for errors raised without them (FastAPI's own
# 404/405, plain HTTPExceptions).
_DEFAULTS = {
    400: ("bad_request", "Check the request against the reference."),
    401: ("unauthorized", "Send a valid key in the X-API-Key header."),
    403: ("forbidden", "This key can't read that data."),
    404: ("not_found", f"Check the path. The endpoints are {ENDPOINTS}."),
    405: ("method_not_allowed", "The data API is read-only: use GET."),
    422: ("invalid_parameter", "Fix the parameters listed in `errors`."),
    429: ("rate_limited", "Wait for the number of seconds in the Retry-After header, then retry."),
}


def _body(request_id: str, status: int, code: str, message: str, hint: str | None,
          anchor: str, errors: list | None = None) -> dict:
    error = {"status": status, "code": code, "message": message, "hint": hint,
             "docs": _docs_url(anchor), "request_id": request_id}
    if errors is not None:
        error["errors"] = errors
    return {"detail": message, "error": error}


def _respond(request: Request, status: int, body: dict, headers: dict | None = None) -> JSONResponse:
    request_id = body["error"]["request_id"]
    # Log what a support request will quote: the id, never the key itself.
    logger.info("api_error request_id=%s status=%s code=%s path=%s",
                request_id, status, body["error"]["code"], request.url.path)
    return JSONResponse(body, status_code=status, headers={**(headers or {}), "X-Request-ID": request_id})


def _new_id() -> str:
    return uuid.uuid4().hex[:16]


async def _http_error(request: Request, exc: StarletteHTTPException):
    if not request.url.path.startswith(API_PREFIX):
        return await http_exception_handler(request, exc)
    code, hint = _DEFAULTS.get(exc.status_code, ("error", None))
    anchor = "errors"
    message = exc.detail if isinstance(exc.detail, str) else "Request failed"
    if isinstance(exc, ApiError):
        code, hint, anchor = exc.code, exc.hint, exc.anchor
    elif exc.status_code == 404 and message == "Not Found":
        message = f"No endpoint at {request.url.path}"
    elif exc.status_code == 405:
        message = f"{request.method} is not allowed on {request.url.path}"
    return _respond(request, exc.status_code,
                    _body(_new_id(), exc.status_code, code, message, hint, anchor),
                    getattr(exc, "headers", None))


def _parameter(loc) -> str:
    # loc is e.g. ("query", "start_date") or ("query", "device_id", 0).
    parts = [str(p) for p in loc if p not in ("query", "path", "header", "body")]
    return parts[0] if parts else "request"


async def _validation_error(request: Request, exc: RequestValidationError):
    if not request.url.path.startswith(API_PREFIX):
        return await request_validation_exception_handler(request, exc)
    errors = []
    for e in exc.errors():
        name = _parameter(e.get("loc", ()))
        item = {"parameter": name, "message": e.get("msg", "Invalid value")}
        if e.get("input") is not None and name != "X-API-Key":  # never echo a key
            item["value"] = e["input"] if isinstance(e["input"], (str, int, float, bool)) else str(e["input"])
        errors.append(item)
    names = ", ".join(dict.fromkeys(e["parameter"] for e in errors))
    message = f"Invalid parameter: {names}" if names else "Invalid request"
    return _respond(request, 422, _body(_new_id(), 422, "invalid_parameter", message,
                                        "Fix the parameters listed in `errors`; dates are ISO-8601, "
                                        "e.g. 2026-06-01 or 2026-06-01T08:00:00Z.",
                                        "parameters", errors))


async def _server_error(request: Request, exc: Exception):
    if not request.url.path.startswith(API_PREFIX):
        return PlainTextResponse("Internal Server Error", status_code=500)
    request_id = _new_id()
    logger.exception("api_unhandled request_id=%s path=%s", request_id, request.url.path)
    return _respond(request, 500, _body(
        request_id, 500, "internal_error", "Something went wrong on our side",
        "Retry later. If it keeps happening, send us the request_id.", "errors"))


def install_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(StarletteHTTPException, _http_error)
    app.add_exception_handler(RequestValidationError, _validation_error)
    app.add_exception_handler(Exception, _server_error)
