-- ============================================================
-- Migración 002: Rol de administrador (RBAC) y borrado seguro de usuarios
-- Ejecutar en pgAdmin (Query Tool dentro de la BD `djsheaven`, como `postgres`)
-- ============================================================

-- 1. Añadir columna `role` a `users` (por defecto siempre 'user')
ALTER TABLE users
ADD COLUMN IF NOT EXISTS role VARCHAR(20) NOT NULL DEFAULT 'user';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_users_role'
  ) THEN
    ALTER TABLE users
    ADD CONSTRAINT chk_users_role CHECK (role IN ('user', 'admin'));
  END IF;
END
$$;

-- 2. Recrear funciones de auth para devolver también `role`
DROP FUNCTION IF EXISTS auth_register_user(TEXT, TEXT);
CREATE FUNCTION auth_register_user(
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
  -- El registro público SIEMPRE fuerza role = 'user' (nunca se acepta desde el cliente)
  RETURN QUERY
  INSERT INTO public.users (username, password_hash, role)
  VALUES (trim(p_username), p_password_hash, 'user')
  RETURNING users.id, users.username, users.role, users.created_at;
END;
$$;

DROP FUNCTION IF EXISTS auth_get_user_by_username(TEXT);
CREATE FUNCTION auth_get_user_by_username(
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

-- 3. Funciones SECURITY DEFINER de administración y auto-eliminación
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

  -- ON DELETE CASCADE elimina automáticamente todas las canciones del usuario en `songs`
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

-- 4. Permisos estrictos de mínimo privilegio para djsheaven_app
REVOKE ALL ON TABLE users FROM djsheaven_app;
GRANT SELECT (id, username, role, created_at) ON TABLE users TO djsheaven_app;

REVOKE ALL ON FUNCTION auth_register_user(TEXT, TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION auth_get_user_by_username(TEXT) FROM PUBLIC;
REVOKE ALL ON FUNCTION admin_list_users(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION admin_delete_user(UUID, UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION auth_delete_own_account(UUID) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION auth_register_user(TEXT, TEXT) TO djsheaven_app;
GRANT EXECUTE ON FUNCTION auth_get_user_by_username(TEXT) TO djsheaven_app;
GRANT EXECUTE ON FUNCTION admin_list_users(UUID) TO djsheaven_app;
GRANT EXECUTE ON FUNCTION admin_delete_user(UUID, UUID) TO djsheaven_app;
GRANT EXECUTE ON FUNCTION auth_delete_own_account(UUID) TO djsheaven_app;
