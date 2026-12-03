"""WorldCuisine REST API. Run:  uvicorn app.main:app --reload   then open http://127.0.0.1:8000/docs"""
import logging
import os

from sqlalchemy import text
from sqlalchemy.exc import SQLAlchemyError

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.core.exceptions import AppError
from app.routers import admin, auth, catalog, collections, countries, dishes, passport, reviews, users
from app.schemas.common import ErrorResponse, ValidationErrorResponse
from app.website import attach_website
from app.db import get_engine

log = logging.getLogger("worldcuisine")

DESCRIPTION = """
Backend for the **WorldCuisine** app: explore dishes by country, keep a watchlist, favorites and tried list,
write reviews, and collect passport stamps.

Data is stored in PostgreSQL. Alembic migrations create the schema and the demo user `u1`. Import the catalog with `python -m app.import_catalog`.

Errors have a `detail` message and a `code`. Invalid request fields also include an `errors` list.
"""


_origins = [origin.strip() for origin in os.getenv("CORS_ORIGINS", "").split(",") if origin.strip()]
app = FastAPI(
    title="WorldCuisine API", version="1.0.0", description=DESCRIPTION,
    docs_url="/docs" if os.getenv("APP_ENV", "development").lower() != "production" else None,
    redoc_url="/redoc" if os.getenv("APP_ENV", "development").lower() != "production" else None,
    openapi_url="/openapi.json" if os.getenv("APP_ENV", "development").lower() != "production" else None,
)

# Same-origin deployment needs no CORS. Explicit origins can be enabled for a split frontend.
if _origins:
    app.add_middleware(
        CORSMiddleware, allow_origins=_origins, allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type"], allow_credentials=False,
    )


@app.exception_handler(AppError)
async def handle_app_error(request: Request, exc: AppError):
    return JSONResponse(status_code=exc.status_code, content={"detail": exc.message, "code": exc.code})


@app.exception_handler(RequestValidationError)
async def handle_validation_error(request: Request, exc: RequestValidationError):
    errors = []
    for error in exc.errors():
        location = error["loc"]
        if location and location[0] == "body":
            location = location[1:]
        field = ".".join(str(part) for part in location) or "body"
        errors.append({"field": field, "message": error["msg"].removeprefix("Value error, ")})
    summary = "; ".join(f"{error['field']}: {error['message']}" for error in errors)
    return JSONResponse(status_code=422, content={"detail": summary, "code": "validation_error", "errors": errors})


@app.exception_handler(StarletteHTTPException)
async def handle_http_error(request: Request, exc: StarletteHTTPException):
    code = {404: "not_found", 405: "method_not_allowed"}.get(exc.status_code, "http_error")
    return JSONResponse(status_code=exc.status_code, headers=exc.headers,
                        content={"detail": str(exc.detail), "code": code})


@app.exception_handler(Exception)
async def handle_unexpected(request: Request, exc: Exception):
    log.exception("Unhandled error on %s %s", request.method, request.url.path)
    return JSONResponse(status_code=500, content={"detail": "Internal server error", "code": "server_error"})


for module in (auth, countries, dishes, users, collections, reviews, passport, catalog, admin):
    app.include_router(module.router, responses={
        422: {"model": ValidationErrorResponse, "description": "Validation or invalid reference"},
        503: {"model": ErrorResponse, "description": "Database temporarily unavailable"},
    })


@app.get("/", tags=["Meta"], summary="API info")
def root():
    return {"name": "WorldCuisine API", "docs": "/docs", "version": app.version}


@app.get("/health", tags=["Meta"], summary="Liveness check")
def health():
    return {"status": "ok"}


@app.get("/ready", tags=["Meta"], summary="Readiness check (includes PostgreSQL)")
def ready():
    try:
        with get_engine().connect() as connection:
            connection.execute(text("SELECT 1"))
    except (SQLAlchemyError, RuntimeError):
        log.exception("Readiness check failed")
        return JSONResponse(status_code=503, content={"status": "unavailable", "code": "database_unavailable"})
    return {"status": "ready"}


attach_website(app)
