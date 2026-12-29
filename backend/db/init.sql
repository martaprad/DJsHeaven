-- ============================================================
-- DJsHeaven - Esquema reproducible PostgreSQL 17 con RLS y RBAC
-- Usado para referencia documental y para el perfil opcional
-- `docker compose --profile docker-db up`.
-- ============================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'djsheaven_app') THEN
    CREATE ROLE djsheaven_app LOGIN PASSWORD 'djsheaven_dev_password'
      NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS;
  END IF;
END
$$;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username VARCHAR(50) NOT NULL,
  password_hash TEXT NOT NULL,
  role VARCHAR(20) NOT NULL DEFAULT 'user',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_username_length CHECK (char_length(trim(username)) >= 3),
  CONSTRAINT chk_users_role CHECK (role IN ('user', 'admin'))
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_username_lower ON users (LOWER(username));

CREATE TABLE IF NOT EXISTS songs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name VARCHAR(120) NOT NULL,
  bpm INTEGER NOT NULL CHECK (bpm BETWEEN 60 AND 200),
  total_bars INTEGER NOT NULL CHECK (total_bars BETWEEN 2 AND 32),
  project_data JSONB NOT NULL CHECK (jsonb_typeof(project_data) = 'object'),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_songs_user_updated ON songs (user_id, updated_at DESC);

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_songs_updated_at ON songs;
CREATE TRIGGER trg_songs_updated_at
BEFORE UPDATE ON songs
FOR EACH ROW
EXECUTE FUNCTION set_updated_at();

-- Row-Level Security en songs y users
ALTER TABLE songs ENABLE ROW LEVEL SECURITY;
ALTER TABLE songs FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS songs_owner_isolation ON songs;
CREATE POLICY songs_owner_isolation ON songs
  FOR ALL
  TO djsheaven_app
  USING (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid)
  WITH CHECK (user_id = NULLIF(current_setting('app.current_user_id', true), '')::uuid);

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS users_self_isolation ON users;
CREATE POLICY users_self_isolation ON users
  FOR SELECT
  TO djsheaven_app
  USING (id = NULLIF(current_setting('app.current_user_id', true), '')::uuid);

-- Funciones SECURITY DEFINER acotadas para registro, login y administración
CREATE OR REPLACE FUNCTION auth_register_user(
  p_username TEXT,
  p_password_hash TEXT
)
RETURNS TABLE (
  id UUID,
  username VARCHAR(50),
  role VARCHAR(20),
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RETURN QUERY
  INSERT INTO public.users (username, password_hash, role)
  VALUES (trim(p_username), p_password_hash, 'user')
  RETURNING users.id, users.username, users.role, users.created_at;
END;
$$;

CREATE OR REPLACE FUNCTION auth_get_user_by_username(
  p_username TEXT
)
RETURNS TABLE (
  id UUID,
  username VARCHAR(50),
  role VARCHAR(20),
  password_hash TEXT,
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  RETURN QUERY
  SELECT u.id, u.username, u.role, u.password_hash, u.created_at
  FROM public.users u
  WHERE LOWER(u.username) = LOWER(trim(p_username))
  LIMIT 1;
END;
$$;

CREATE OR REPLACE FUNCTION admin_list_users(p_actor_id UUID)
RETURNS TABLE (
  id UUID,
  username VARCHAR(50),
  role VARCHAR(20),
  created_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.users u WHERE u.id = p_actor_id AND u.role = 'admin'
  ) THEN
    RAISE EXCEPTION 'Permisos de administrador requeridos' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT u.id, u.username, u.role, u.created_at
  FROM public.users u
  ORDER BY u.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION admin_delete_user(
  p_actor_id UUID,
  p_target_id UUID
)
RETURNS TABLE (id UUID)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.users u WHERE u.id = p_actor_id AND u.role = 'admin'
  ) THEN
    RAISE EXCEPTION 'Permisos de administrador requeridos' USING ERRCODE = '42501';
  END IF;

  IF p_actor_id = p_target_id THEN
    RAISE EXCEPTION 'Un administrador no puede eliminarse a sí mismo' USING ERRCODE = '23514';
  END IF;

  RETURN QUERY
  DELETE FROM public.users u
  WHERE u.id = p_target_id
  RETURNING u.id;
END;
$$;

CREATE OR REPLACE FUNCTION auth_delete_own_account(p_user_id UUID)
RETURNS TABLE (id UUID)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_current_user UUID;
BEGIN
  v_current_user := NULLIF(current_setting('app.current_user_id', true), '')::uuid;
  IF v_current_user IS NULL OR v_current_user <> p_user_id THEN
    RAISE EXCEPTION 'Solo puedes eliminar tu propia cuenta autenticada' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  DELETE FROM public.users u
  WHERE u.id = p_user_id
  RETURNING u.id;
END;
$$;

REVOKE ALL ON SCHEMA public FROM PUBLIC;
REVOKE ALL ON TABLE users, songs FROM PUBLIC;
REVOKE ALL ON FUNCTION auth_register_user(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION auth_get_user_by_username(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION admin_list_users(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION admin_delete_user(UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION auth_delete_own_account(UUID) FROM PUBLIC;

GRANT USAGE ON SCHEMA public TO djsheaven_app;
GRANT SELECT (id, username, role, created_at) ON TABLE users TO djsheaven_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE songs TO djsheaven_app;
GRANT EXECUTE ON FUNCTION auth_register_user(TEXT, TEXT) TO djsheaven_app;
GRANT EXECUTE ON FUNCTION auth_get_user_by_username(TEXT) TO djsheaven_app;
GRANT EXECUTE ON FUNCTION admin_list_users(UUID) TO djsheaven_app;
GRANT EXECUTE ON FUNCTION admin_delete_user(UUID, UUID) TO djsheaven_app;
GRANT EXECUTE ON FUNCTION auth_delete_own_account(UUID) TO djsheaven_app;
