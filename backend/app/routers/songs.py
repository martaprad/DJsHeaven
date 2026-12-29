from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response, status
from psycopg.types.json import Jsonb

from app import db
from app.dependencies import AuthenticatedUser, get_current_user
from app.schemas.song import SongDetail, SongSaveRequest, SongSummary

router = APIRouter(prefix="/api/songs", tags=["songs"])


@router.get("", response_model=list[SongSummary])
def list_songs(current_user: AuthenticatedUser = Depends(get_current_user)) -> list[SongSummary]:
    """
    Lista las canciones guardadas del usuario autenticado.
    PostgreSQL aplica automáticamente la política RLS `songs_owner_isolation`.
    """
    with db.get_rls_db_connection(current_user.id) as conn:
        rows = conn.execute(
            """
            SELECT id, name, bpm, total_bars, created_at, updated_at
            FROM songs
            ORDER BY updated_at DESC
            """
        ).fetchall()
    return [SongSummary(**row) for row in rows]


@router.get("/{song_id}", response_model=SongDetail)
def get_song(
    song_id: UUID,
    current_user: AuthenticatedUser = Depends(get_current_user),
) -> SongDetail:
    """Obtiene una canción completa (incluyendo project_data JSONB) si pertenece al usuario."""
    with db.get_rls_db_connection(current_user.id) as conn:
        row = conn.execute(
            """
            SELECT id, name, bpm, total_bars, project_data, created_at, updated_at
            FROM songs
            WHERE id = %s
            """,
            (song_id,),
        ).fetchone()

    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Canción no encontrada.",
        )
    return SongDetail(**row)


@router.post("", response_model=SongDetail, status_code=status.HTTP_201_CREATED)
def create_song(
    payload: SongSaveRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
) -> SongDetail:
    """Guarda una nueva composición musical asociada al usuario autenticado."""
    with db.get_rls_db_connection(current_user.id) as conn:
        row = conn.execute(
            """
            INSERT INTO songs (user_id, name, bpm, total_bars, project_data)
            VALUES (%s, %s, %s, %s, %s)
            RETURNING id, name, bpm, total_bars, project_data, created_at, updated_at
            """,
            (
                current_user.id,
                payload.name,
                payload.bpm,
                payload.total_bars,
                Jsonb(payload.project_data),
            ),
        ).fetchone()

    if not row:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="No se pudo guardar la canción.",
        )
    return SongDetail(**row)


@router.put("/{song_id}", response_model=SongDetail)
def update_song(
    song_id: UUID,
    payload: SongSaveRequest,
    current_user: AuthenticatedUser = Depends(get_current_user),
) -> SongDetail:
    """Actualiza una composición existente del usuario (RLS impide editar canciones ajenas)."""
    with db.get_rls_db_connection(current_user.id) as conn:
        row = conn.execute(
            """
            UPDATE songs
            SET name = %s,
                bpm = %s,
                total_bars = %s,
                project_data = %s
            WHERE id = %s
            RETURNING id, name, bpm, total_bars, project_data, created_at, updated_at
            """,
            (
                payload.name,
                payload.bpm,
                payload.total_bars,
                Jsonb(payload.project_data),
                song_id,
            ),
        ).fetchone()

    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Canción no encontrada o sin permisos para modificarla.",
        )
    return SongDetail(**row)


@router.delete("/{song_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_song(
    song_id: UUID,
    current_user: AuthenticatedUser = Depends(get_current_user),
) -> Response:
    """Elimina una composición perteneciente al usuario autenticado."""
    with db.get_rls_db_connection(current_user.id) as conn:
        row = conn.execute(
            "DELETE FROM songs WHERE id = %s RETURNING id",
            (song_id,),
        ).fetchone()

    if not row:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Canción no encontrada.",
        )
    return Response(status_code=status.HTTP_204_NO_CONTENT)
