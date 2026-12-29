from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.db import close_db_pool, init_db_pool
from app.routers import admin, auth, health, songs


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db_pool()
    try:
        yield
    finally:
        close_db_pool()


def create_app() -> FastAPI:
    settings = get_settings()

    application = FastAPI(
        title="DJsHeaven API",
        version="1.0.0",
        description=(
            "API REST educativa para DJsHeaven Studio con autenticación Argon2id + JWT "
            "y aislamiento de datos mediante PostgreSQL Row-Level Security (RLS)."
        ),
        lifespan=lifespan,
    )

    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type"],
    )

    application.include_router(health.router)
    application.include_router(auth.router)
    application.include_router(songs.router)
    application.include_router(
        admin.router,
        include_in_schema=settings.show_admin_endpoints_in_docs,
    )
    return application


app = create_app()
