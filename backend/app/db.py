from collections.abc import Iterator
from contextlib import contextmanager
from uuid import UUID

import psycopg
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from app.config import get_settings

_pool: ConnectionPool | None = None


def init_db_pool() -> ConnectionPool:
    """Inicializa el pool de conexiones PostgreSQL usando el rol restringido djsheaven_app."""
    global _pool
    if _pool is None:
        settings = get_settings()
        _pool = ConnectionPool(
            conninfo=settings.database_url,
            min_size=1,
            max_size=10,
            open=True,
            kwargs={"row_factory": dict_row},
        )
    return _pool


def close_db_pool() -> None:
    """Cierra limpiamente el pool de conexiones al detener la aplicación."""
    global _pool
    if _pool is not None:
        _pool.close()
        _pool = None


def get_pool() -> ConnectionPool:
    if _pool is None:
        return init_db_pool()
    return _pool


@contextmanager
def get_db_connection() -> Iterator[psycopg.Connection]:
    """
    Conexión transaccional estándar (sin contexto de usuario RLS).
    Usada únicamente para healthcheck y funciones SECURITY DEFINER de registro/login.
    """
    pool = get_pool()
    with pool.connection() as conn:
        yield conn


@contextmanager
def get_rls_db_connection(user_id: UUID) -> Iterator[psycopg.Connection]:
    """
    Conexión transaccional con contexto Row-Level Security (RLS) activo.

    Ejecuta `set_config('app.current_user_id', <user_id>, true)` al inicio de la transacción.
    El parámetro `true` (equivalente a SET LOCAL) garantiza que el valor desaparezca
    automáticamente al finalizar la transacción, evitando fugas entre usuarios del pool.
    """
    pool = get_pool()
    with pool.connection() as conn:
        with conn.transaction():
            conn.execute(
                "SELECT set_config('app.current_user_id', %s, true)",
                (str(user_id),),
            )
            yield conn
