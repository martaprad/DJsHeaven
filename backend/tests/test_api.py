from contextlib import contextmanager
from datetime import datetime, timezone
from typing import Any
from uuid import UUID, uuid4

import psycopg
import pytest
from fastapi.testclient import TestClient
from psycopg.types.json import Jsonb

from app import db
from app.main import create_app


class _FakeResult:
    def __init__(self, rows: list[dict[str, Any]]):
        self._rows = rows

    def fetchone(self) -> dict[str, Any] | None:
        return self._rows[0] if self._rows else None

    def fetchall(self) -> list[dict[str, Any]]:
        return list(self._rows)


class _InMemoryRlsStore:
    """Simula en memoria la BD PostgreSQL con funciones SECURITY DEFINER, RBAC y políticas RLS."""

    def __init__(self) -> None:
        self.users: dict[UUID, dict[str, Any]] = {}
        self.songs: dict[UUID, dict[str, Any]] = {}

    def promote_to_admin(self, user_id: UUID) -> None:
        self.users[user_id]["role"] = "admin"

    def execute(self, sql: str, params: tuple[Any, ...] | None, rls_user_id: UUID | None) -> _FakeResult:
        q = " ".join(sql.split()).lower()
        params = params or ()

        if "select current_user" in q:
            return _FakeResult([{"role_name": "djsheaven_app"}])

        if "from auth_register_user(" in q:
            username, password_hash = str(params[0]).strip(), str(params[1])
            if any(u["username"].lower() == username.lower() for u in self.users.values()):
                raise psycopg.errors.UniqueViolation("duplicate key value violates unique constraint")
            uid = uuid4()
            now = datetime.now(timezone.utc)
            user = {
                "id": uid,
                "username": username,
                "role": "user",
                "password_hash": password_hash,
                "created_at": now,
            }
            self.users[uid] = user
            return _FakeResult([{"id": uid, "username": username, "role": "user", "created_at": now}])

        if "from auth_get_user_by_username(" in q:
            target = str(params[0]).strip().lower()
            for u in self.users.values():
                if u["username"].lower() == target:
                    return _FakeResult([dict(u)])
            return _FakeResult([])

        if "from admin_list_users(" in q:
            actor_id = params[0]
            actor = self.users.get(actor_id)
            if not actor or actor["role"] != "admin":
                raise psycopg.errors.InsufficientPrivilege("admin role required")
            return _FakeResult(
                [
                    {
                        "id": u["id"],
                        "username": u["username"],
                        "role": u["role"],
                        "created_at": u["created_at"],
                    }
                    for u in self.users.values()
                ]
            )

        if "from admin_delete_user(" in q:
            actor_id, target_id = params
            actor = self.users.get(actor_id)
            if not actor or actor["role"] != "admin":
                raise psycopg.errors.InsufficientPrivilege("admin role required")
            if actor_id == target_id:
                raise psycopg.errors.CheckViolation("admin cannot self-delete")
            if target_id not in self.users:
                return _FakeResult([])
            del self.users[target_id]
            # Simula ON DELETE CASCADE en songs
            self.songs = {sid: s for sid, s in self.songs.items() if s["user_id"] != target_id}
            return _FakeResult([{"id": target_id}])

        if "from auth_delete_own_account(" in q:
            user_id = params[0]
            if rls_user_id is None or rls_user_id != user_id:
                raise psycopg.errors.InsufficientPrivilege("cannot delete another user")
            if user_id not in self.users:
                return _FakeResult([])
            del self.users[user_id]
            self.songs = {sid: s for sid, s in self.songs.items() if s["user_id"] != user_id}
            return _FakeResult([{"id": user_id}])

        if q.startswith("select ") and "from users where id = %s" in q:
            requested_id = params[0]
            if rls_user_id is None or requested_id != rls_user_id:
                return _FakeResult([])
            user = self.users.get(requested_id)
            if not user:
                return _FakeResult([])
            return _FakeResult(
                [
                    {
                        "id": user["id"],
                        "username": user["username"],
                        "role": user["role"],
                        "created_at": user["created_at"],
                    }
                ]
            )

        if q.startswith("insert into songs"):
            user_id, name, bpm, total_bars, project_data = params
            if rls_user_id is None or user_id != rls_user_id:
                raise psycopg.errors.InsufficientPrivilege("new row violates row-level security policy")
            sid = uuid4()
            now = datetime.now(timezone.utc)
            raw_json = project_data.obj if isinstance(project_data, Jsonb) else project_data
            song = {
                "id": sid,
                "user_id": user_id,
                "name": name,
                "bpm": bpm,
                "total_bars": total_bars,
                "project_data": raw_json,
                "created_at": now,
                "updated_at": now,
            }
            self.songs[sid] = song
            return _FakeResult([self._public_song(song)])

        if q.startswith("delete from songs where id = %s"):
            song_id = params[0]
            song = self.songs.get(song_id)
            if not song or rls_user_id is None or song["user_id"] != rls_user_id:
                return _FakeResult([])
            del self.songs[song_id]
            return _FakeResult([{"id": song_id}])

        if q.startswith("select ") and "from songs order by" in q:
            visible = [
                self._public_song(s, include_data=False)
                for s in self.songs.values()
                if rls_user_id is not None and s["user_id"] == rls_user_id
            ]
            return _FakeResult(visible)

        if q.startswith("select ") and "from songs where id = %s" in q:
            song = self.songs.get(params[0])
            if not song or rls_user_id is None or song["user_id"] != rls_user_id:
                return _FakeResult([])
            return _FakeResult([self._public_song(song)])

        if q.startswith("update songs set"):
            name, bpm, total_bars, project_data, song_id = params
            song = self.songs.get(song_id)
            if not song or rls_user_id is None or song["user_id"] != rls_user_id:
                return _FakeResult([])
            raw_json = project_data.obj if isinstance(project_data, Jsonb) else project_data
            song.update(
                {
                    "name": name,
                    "bpm": bpm,
                    "total_bars": total_bars,
                    "project_data": raw_json,
                    "updated_at": datetime.now(timezone.utc),
                }
            )
            return _FakeResult([self._public_song(song)])

        raise AssertionError(f"Consulta SQL no soportada en el stub de test: {sql}")

    @staticmethod
    def _public_song(song: dict[str, Any], include_data: bool = True) -> dict[str, Any]:
        result = {
            "id": song["id"],
            "name": song["name"],
            "bpm": song["bpm"],
            "total_bars": song["total_bars"],
            "created_at": song["created_at"],
            "updated_at": song["updated_at"],
        }
        if include_data:
            result["project_data"] = song["project_data"]
        return result


class _FakeConn:
    def __init__(self, store: _InMemoryRlsStore, rls_user_id: UUID | None = None):
        self._store = store
        self._rls_user_id = rls_user_id

    @contextmanager
    def transaction(self):
        yield

    def execute(self, sql: str, params: tuple[Any, ...] | None = None) -> _FakeResult:
        return self._store.execute(sql, params, self._rls_user_id)


@pytest.fixture()
def store_and_client(monkeypatch: pytest.MonkeyPatch):
    store = _InMemoryRlsStore()

    monkeypatch.setattr("app.main.init_db_pool", lambda: None)
    monkeypatch.setattr("app.main.close_db_pool", lambda: None)

    @contextmanager
    def fake_db_conn():
        yield _FakeConn(store, None)

    @contextmanager
    def fake_rls_conn(user_id: UUID):
        yield _FakeConn(store, user_id)

    monkeypatch.setattr(db, "get_db_connection", fake_db_conn)
    monkeypatch.setattr(db, "get_rls_db_connection", fake_rls_conn)

    app = create_app()
    with TestClient(app) as test_client:
        yield store, test_client


@pytest.fixture()
def client(store_and_client) -> TestClient:
    return store_and_client[1]


def _sample_song_payload(name: str = "Eurodance Summer") -> dict[str, Any]:
    return {
        "name": name,
        "bpm": 128,
        "total_bars": 4,
        "project_data": {
            "name": name,
            "bpm": 128,
            "timeSignature": [4, 4],
            "totalBars": 4,
            "masterVolume": 0.8,
            "tracks": [],
        },
    }


def test_health_endpoint(client: TestClient) -> None:
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json() == {"status": "ok", "database": "connected", "db_role": "djsheaven_app"}


def test_register_duplicate_validation_login_and_me(client: TestClient) -> None:
    reg = client.post("/api/auth/register", json={"username": "MartaDJ", "password": "secret123"})
    assert reg.status_code == 201
    body = reg.json()
    assert body["user"]["username"] == "MartaDJ"
    assert body["user"]["role"] == "user"
    assert "password_hash" not in body["user"]
    token = body["access_token"]

    dup = client.post("/api/auth/register", json={"username": "martadj", "password": "other123"})
    assert dup.status_code == 409

    bad_login = client.post("/api/auth/login", json={"username": "MartaDJ", "password": "wrong!"})
    assert bad_login.status_code == 401

    good_login = client.post("/api/auth/login", json={"username": "martadj", "password": "secret123"})
    assert good_login.status_code == 200

    assert client.get("/api/auth/me").status_code == 401
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["username"] == "MartaDJ"
    assert me.json()["role"] == "user"


def test_songs_crud_and_rls_isolation_between_users(client: TestClient) -> None:
    user_a = client.post("/api/auth/register", json={"username": "user_a", "password": "passwordA"}).json()
    user_b = client.post("/api/auth/register", json={"username": "user_b", "password": "passwordB"}).json()
    headers_a = {"Authorization": f"Bearer {user_a['access_token']}"}
    headers_b = {"Authorization": f"Bearer {user_b['access_token']}"}

    created = client.post("/api/songs", json=_sample_song_payload("Track A"), headers=headers_a)
    assert created.status_code == 201
    song_id = created.json()["id"]

    assert len(client.get("/api/songs", headers=headers_a).json()) == 1
    assert client.get(f"/api/songs/{song_id}", headers=headers_a).status_code == 200

    assert client.get("/api/songs", headers=headers_b).json() == []
    assert client.get(f"/api/songs/{song_id}", headers=headers_b).status_code == 404
    assert (
        client.put(f"/api/songs/{song_id}", json=_sample_song_payload("Hacked"), headers=headers_b).status_code
        == 404
    )
    assert client.delete(f"/api/songs/{song_id}", headers=headers_b).status_code == 404

    updated = client.put(
        f"/api/songs/{song_id}",
        json=_sample_song_payload("Track A v2"),
        headers=headers_a,
    )
    assert updated.status_code == 200
    assert updated.json()["name"] == "Track A v2"

    deleted = client.delete(f"/api/songs/{song_id}", headers=headers_a)
    assert deleted.status_code == 204
    assert client.get("/api/songs", headers=headers_a).json() == []


def test_admin_rbac_list_and_delete_users(store_and_client) -> None:
    store, client = store_and_client

    admin_reg = client.post("/api/auth/register", json={"username": "boss_admin", "password": "adminPass1"}).json()
    victim_reg = client.post("/api/auth/register", json={"username": "normal_user", "password": "userPass1"}).json()

    admin_id = UUID(admin_reg["user"]["id"])
    victim_id = UUID(victim_reg["user"]["id"])
    headers_admin = {"Authorization": f"Bearer {admin_reg['access_token']}"}
    headers_victim = {"Authorization": f"Bearer {victim_reg['access_token']}"}

    # Un usuario normal recibe 403 Forbidden en endpoints de admin
    assert client.get("/api/admin/users", headers=headers_victim).status_code == 403
    assert client.delete(f"/api/admin/users/{admin_id}", headers=headers_victim).status_code == 403

    # Promovemos a admin (equivalente al UPDATE en pgAdmin)
    store.promote_to_admin(admin_id)

    # Creamos una canción del usuario normal para verificar el borrado en cascada
    client.post("/api/songs", json=_sample_song_payload("Victim Song"), headers=headers_victim)
    assert len(store.songs) == 1

    # Admin lista usuarios (sin exponer password_hash)
    listed = client.get("/api/admin/users", headers=headers_admin)
    assert listed.status_code == 200
    assert len(listed.json()) == 2
    assert all("password_hash" not in u for u in listed.json())

    # Admin no puede borrarse a sí mismo (400)
    assert client.delete(f"/api/admin/users/{admin_id}", headers=headers_admin).status_code == 400

    # Admin elimina al usuario normal y se borran sus canciones en cascada
    assert client.delete(f"/api/admin/users/{victim_id}", headers=headers_admin).status_code == 204
    assert len(store.songs) == 0
    assert client.delete(f"/api/admin/users/{victim_id}", headers=headers_admin).status_code == 404


def test_user_can_delete_own_account_with_password_confirmation(store_and_client) -> None:
    store, client = store_and_client
    reg = client.post("/api/auth/register", json={"username": "self_del", "password": "myPassword9"}).json()
    headers = {"Authorization": f"Bearer {reg['access_token']}"}

    client.post("/api/songs", json=_sample_song_payload("My Song"), headers=headers)
    assert len(store.songs) == 1

    # Contraseña incorrecta -> 401
    bad = client.request("DELETE", "/api/auth/me", json={"password": "wrongPassword"}, headers=headers)
    assert bad.status_code == 401
    assert len(store.songs) == 1

    # Contraseña correcta -> 204 y cascada en canciones
    ok = client.request("DELETE", "/api/auth/me", json={"password": "myPassword9"}, headers=headers)
    assert ok.status_code == 204
    assert len(store.songs) == 0
    assert client.get("/api/auth/me", headers=headers).status_code == 404


def test_song_validation_rejects_invalid_bpm_and_missing_tracks(client: TestClient) -> None:
    user = client.post("/api/auth/register", json={"username": "val_user", "password": "password1"}).json()
    headers = {"Authorization": f"Bearer {user['access_token']}"}

    bad_bpm = _sample_song_payload()
    bad_bpm["bpm"] = 500
    assert client.post("/api/songs", json=bad_bpm, headers=headers).status_code == 422

    bad_data = _sample_song_payload()
    bad_data["project_data"] = {"name": "sin pistas"}
    assert client.post("/api/songs", json=bad_data, headers=headers).status_code == 422
