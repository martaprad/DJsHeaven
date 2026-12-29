from datetime import datetime
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field, field_validator


class SongSaveRequest(BaseModel):
    """Payload para crear o actualizar una canción en PostgreSQL."""

    name: str = Field(..., min_length=1, max_length=120)
    bpm: int = Field(..., ge=60, le=200)
    total_bars: int = Field(..., ge=2, le=32)
    project_data: dict[str, Any] = Field(
        ...,
        description="Documento JSONB completo del SongProject (tracks, clips, compases, etc.).",
    )

    @field_validator("name")
    @classmethod
    def strip_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("El nombre de la canción no puede estar vacío.")
        return cleaned

    @field_validator("project_data")
    @classmethod
    def validate_project_data(cls, value: dict[str, Any]) -> dict[str, Any]:
        if "tracks" not in value or not isinstance(value["tracks"], list):
            raise ValueError("project_data debe incluir la lista 'tracks'.")
        return value


class SongSummary(BaseModel):
    """Resumen ligero para listar 'Mis canciones' sin transferir todo el JSONB."""

    id: UUID
    name: str
    bpm: int
    total_bars: int
    created_at: datetime
    updated_at: datetime


class SongDetail(SongSummary):
    """Canción completa incluyendo el JSONB project_data para cargarla en el secuenciador."""

    project_data: dict[str, Any]
