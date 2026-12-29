from uuid import UUID

import psycopg
from fastapi import APIRouter, Depends, HTTPException, Response, status

from app import db
from app.dependencies import AuthenticatedUser, require_admin
from app.schemas.auth import UserPublic

router = APIRouter(prefix="/api/admin", tags=["admin"])


@router.get("/users", response_model=list[UserPublic])
def admin_list_users(
    admin_user: AuthenticatedUser = Depends(require_admin),
) -> list[UserPublic]:
    """
    Lista todos los usuarios registrados (solo administradores).
    Usa la función SECURITY DEFINER `admin_list_users` (nunca expone password_hash).
    """
    try:
        with db.get_rls_db_connection(admin_user.id) as conn:
            rows = conn.execute(
                "SELECT id, username, role, created_at FROM admin_list_users(%s)",
                (admin_user.id,),
            ).fetchall()
    except psycopg.errors.InsufficientPrivilege as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Se requieren permisos de administrador.",
        ) from exc

    return [UserPublic(**row) for row in rows]


@router.delete("/users/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def admin_delete_user(
    user_id: UUID,
    admin_user: AuthenticatedUser = Depends(require_admin),
) -> Response:
    """
    Elimina un usuario y todas sus canciones asociadas (ON DELETE CASCADE).
    Protegido doblemente: dependencia `require_admin` en FastAPI + verificación de rol en PostgreSQL.
    """
    if user_id == admin_user.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Un administrador no puede eliminarse a sí mismo desde este endpoint.",
        )

    try:
        with db.get_rls_db_connection(admin_user.id) as conn:
            deleted = conn.execute(
                "SELECT id FROM admin_delete_user(%s, %s)",
                (admin_user.id, user_id),
            ).fetchone()
    except psycopg.errors.InsufficientPrivilege as exc:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Se requieren permisos de administrador.",
        ) from exc
    except psycopg.errors.CheckViolation as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Un administrador no puede eliminarse a sí mismo.",
        ) from exc

    if not deleted:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Usuario no encontrado.",
        )

    return Response(status_code=status.HTTP_204_NO_CONTENT)
