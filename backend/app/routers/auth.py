import psycopg
from fastapi import APIRouter, Depends, HTTPException, Response, status

from app import db
from app.dependencies import AuthenticatedUser, get_current_user
from app.schemas.auth import (
    AuthCredentialsRequest,
    AuthResponse,
    DeleteOwnAccountRequest,
    UserPublic,
)
from app.security import create_access_token, hash_password, verify_password

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/register", response_model=AuthResponse, status_code=status.HTTP_201_CREATED)
def register(payload: AuthCredentialsRequest) -> AuthResponse:
    """
    Registra un nuevo usuario validando unicidad insensible a mayúsculas en PostgreSQL.
    Hashea la contraseña con Argon2id y usa la función SECURITY DEFINER `auth_register_user`.
    """
    password_hash = hash_password(payload.password)

    try:
        with db.get_db_connection() as conn:
            with conn.transaction():
                row = conn.execute(
                    "SELECT id, username, role, created_at FROM auth_register_user(%s, %s)",
                    (payload.username, password_hash),
                ).fetchone()
    except psycopg.errors.UniqueViolation as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Ese nombre de usuario ya está registrado. Elige otro.",
        ) from exc

    if not row:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="No se pudo completar el registro del usuario.",
        )

    user = UserPublic(**row)
    token = create_access_token(user.id, user.username)
    return AuthResponse(access_token=token, user=user)


@router.post("/login", response_model=AuthResponse)
def login(payload: AuthCredentialsRequest) -> AuthResponse:
    """
    Autentica un usuario mediante la función SECURITY DEFINER `auth_get_user_by_username`
    y verifica el hash Argon2id.
    """
    with db.get_db_connection() as conn:
        row = conn.execute(
            "SELECT id, username, role, password_hash, created_at FROM auth_get_user_by_username(%s)",
            (payload.username,),
        ).fetchone()

    if not row or not verify_password(payload.password, row["password_hash"]):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Usuario o contraseña incorrectos.",
        )

    user = UserPublic(
        id=row["id"],
        username=row["username"],
        role=row.get("role", "user"),
        created_at=row["created_at"],
    )
    token = create_access_token(user.id, user.username)
    return AuthResponse(access_token=token, user=user)


@router.get("/me", response_model=UserPublic)
def get_me(current_user: AuthenticatedUser = Depends(get_current_user)) -> UserPublic:
    """
    Devuelve el perfil del usuario autenticado consultando la tabla `users`
    bajo protección Row-Level Security (RLS).
    """
    with db.get_rls_db_connection(current_user.id) as conn:
        row = conn.execute(
            "SELECT id, username, role, created_at FROM users WHERE id = %s",
            (current_user.id,),
        ).fetchone()

    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Usuario no encontrado.",
        )

    return UserPublic(**row)


@router.delete("/me", status_code=status.HTTP_204_NO_CONTENT)
def delete_my_account(
    payload: DeleteOwnAccountRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
) -> Response:
    """
    Permite al usuario autenticado eliminar su propia cuenta (y todas sus canciones por cascada),
    exigiendo confirmación de su contraseña actual.
    """
    with db.get_db_connection() as conn:
        auth_row = conn.execute(
            "SELECT id, username, role, password_hash, created_at FROM auth_get_user_by_username(%s)",
            (current_user.username,),
        ).fetchone()

    if (
        not auth_row
        or auth_row["id"] != current_user.id
        or not verify_password(payload.password, auth_row["password_hash"])
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Contraseña incorrecta. No se ha eliminado la cuenta.",
        )

    with db.get_rls_db_connection(current_user.id) as conn:
        deleted = conn.execute(
            "SELECT id FROM auth_delete_own_account(%s)",
            (current_user.id,),
        ).fetchone()

    if not deleted:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Usuario no encontrado.",
        )

    return Response(status_code=status.HTTP_204_NO_CONTENT)
