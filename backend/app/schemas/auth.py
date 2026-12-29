from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, Field, field_validator


class AuthCredentialsRequest(BaseModel):
    """Credenciales simples (usuario y contraseña, sin email) para registro o inicio de sesión."""

    username: str = Field(..., min_length=3, max_length=50)
    password: str = Field(..., min_length=6, max_length=128)

    @field_validator("username")
    @classmethod
    def normalize_username(cls, value: str) -> str:
        cleaned = value.strip()
        if len(cleaned) < 3:
            raise ValueError("El nombre de usuario debe tener al menos 3 caracteres.")
        if " " in cleaned:
            raise ValueError("El nombre de usuario no puede contener espacios.")
        return cleaned


class DeleteOwnAccountRequest(BaseModel):
    """Confirmación de contraseña actual para eliminar la propia cuenta de forma segura."""

    password: str = Field(..., min_length=1, max_length=128)


class UserPublic(BaseModel):
    """Datos públicos del usuario (nunca incluye password_hash)."""

    id: UUID
    username: str
    role: Literal["user", "admin"] = "user"
    created_at: datetime


class AuthResponse(BaseModel):
    """Respuesta tras registro o login exitoso con token JWT Bearer."""

    access_token: str
    token_type: str = "bearer"
    user: UserPublic
