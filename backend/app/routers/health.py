from fastapi import APIRouter, HTTPException, status

from app import db

router = APIRouter(prefix="/api", tags=["health"])


@router.get("/health")
def health_check() -> dict[str, str]:
    """Comprueba que FastAPI está activo y puede conectarse a PostgreSQL."""
    try:
        with db.get_db_connection() as conn:
            row = conn.execute("SELECT current_user AS role_name").fetchone()
        role_name = row["role_name"] if row else "unknown"
        return {"status": "ok", "database": "connected", "db_role": role_name}
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"No se pudo conectar con PostgreSQL: {exc}",
        ) from exc
