-- ════════════════════════════════════════════════════════════════
-- 018: nombre de usuario único sin importar mayúsculas (BACKLOG #5)
--
-- usuario.html?u=<username> y get_public_profile() buscan con
-- lower(username). Sin una regla de unicidad dos cuentas pueden llamarse
-- "Foo" y "foo": el enlace abre siempre la más vieja y la otra queda sin
-- perfil público. Al 12-dic-2026 hay 1 par así (dos cuentas por correo
-- del 11-ago, una sin actividad).
--
-- Qué hace:
--   1. unique_username(base, id): devuelve base si está libre, o
--      base + "_" + los primeros caracteres del id (4, 6, 8...) hasta
--      que quede libre. Es determinista: la misma cuenta siempre recibe
--      el mismo sufijo.
--   2. Resuelve los repetidos que ya existen: en cada grupo se queda con
--      el nombre la cuenta con más EXP (empate: la más vieja) y las demás
--      pasan a nombre_xxxx.
--   3. Trigger BEFORE INSERT/UPDATE en profiles:
--        - INSERT (handle_new_user al registrarse, o el upsert del
--          cliente): si el nombre está tomado por otra cuenta, le pone el
--          sufijo en vez de hacer fallar el registro (pasa con Google,
--          donde el nombre sale del nombre completo).
--        - UPDATE: si el nombre nuevo está tomado por otra cuenta, se
--          queda con el que tenía. Así el cliente, que reescribe username
--          en cada inicio de sesión desde user_metadata, no le devuelve a
--          una cuenta renombrada el nombre que ya es de otra.
--   4. Índice único en lower(username): la garantía final.
--   5. username_disponible(text): el formulario de registro pregunta
--      antes de crear la cuenta y muestra "ese nombre ya está en uso".
--      Revela si un nombre existe, pero el ranking ya lista todos los
--      nombres a anon desde 005, así que no expone nada nuevo.
--
-- Idempotente. Ejecutar en Supabase → SQL Editor (o como migración).
-- ════════════════════════════════════════════════════════════════

-- 1. Nombre libre para una cuenta ─────────────────────────────────
CREATE OR REPLACE FUNCTION public.unique_username(p_base TEXT, p_id UUID)
RETURNS TEXT
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public AS $$
DECLARE
    v_base  TEXT := left(coalesce(nullif(btrim(p_base), ''), 'usuario'), 100);
    v_hex   TEXT := replace(p_id::text, '-', '');
    v_try   TEXT := v_base;
    v_len   INT  := 4;
BEGIN
    WHILE EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE lower(p.username) = lower(v_try) AND p.id <> p_id
    ) LOOP
        IF v_len > 32 THEN
            RAISE EXCEPTION 'unique_username: no hay nombre libre para %', p_id;
        END IF;
        v_try := v_base || '_' || left(v_hex, v_len);
        v_len := v_len + 2;
    END LOOP;
    RETURN v_try;
END;
$$;

REVOKE ALL ON FUNCTION public.unique_username(TEXT, UUID) FROM PUBLIC, anon, authenticated;

-- 2. Repetidos que ya existen ─────────────────────────────────────
DO $$
DECLARE
    r RECORD;
BEGIN
    FOR r IN
        SELECT id, username
        FROM (
            SELECT p.id, p.username,
                   row_number() OVER (
                       PARTITION BY lower(p.username)
                       ORDER BY p.exp DESC, p.created_at ASC, p.id
                   ) AS rn
            FROM public.profiles p
        ) t
        WHERE t.rn > 1
        ORDER BY id
    LOOP
        UPDATE public.profiles
        SET username   = public.unique_username(r.username, r.id),
            updated_at = now()
        WHERE id = r.id;
    END LOOP;
END;
$$;

-- 3. Guardia en cada alta o cambio ────────────────────────────────
CREATE OR REPLACE FUNCTION public.profiles_username_guard()
RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public AS $$
BEGIN
    NEW.username := coalesce(nullif(btrim(NEW.username), ''), 'usuario');

    IF TG_OP = 'UPDATE' THEN
        IF lower(NEW.username) IS DISTINCT FROM lower(OLD.username)
           AND EXISTS (
               SELECT 1 FROM public.profiles p
               WHERE lower(p.username) = lower(NEW.username) AND p.id <> NEW.id
           ) THEN
            NEW.username := OLD.username;
        END IF;
        RETURN NEW;
    END IF;

    NEW.username := public.unique_username(NEW.username, NEW.id);
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.profiles_username_guard() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_profiles_username_guard ON public.profiles;
CREATE TRIGGER trg_profiles_username_guard
    BEFORE INSERT OR UPDATE OF username ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION public.profiles_username_guard();

-- 4. Garantía ─────────────────────────────────────────────────────
CREATE UNIQUE INDEX IF NOT EXISTS profiles_username_lower_key
    ON public.profiles (lower(username));

-- 5. ¿Está libre? (formulario de registro) ────────────────────────
-- NULL si el texto no es válido; el cliente lo trata como "no se sabe".
CREATE OR REPLACE FUNCTION public.username_disponible(p_username TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public AS $$
BEGIN
    IF p_username IS NULL OR length(btrim(p_username)) = 0 OR length(p_username) > 128 THEN
        RETURN NULL;
    END IF;
    RETURN NOT EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE lower(p.username) = lower(btrim(p_username))
    );
END;
$$;

REVOKE ALL ON FUNCTION public.username_disponible(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.username_disponible(TEXT) TO anon, authenticated;

-- ════════════════════════════════════════════════════════════════
-- Verificación:
--   SELECT lower(username), count(*) FROM public.profiles
--   GROUP BY 1 HAVING count(*) > 1;                         -- 0 filas
--   SELECT indexname FROM pg_indexes
--   WHERE indexname = 'profiles_username_lower_key';        -- 1 fila
--   SELECT public.username_disponible('<un nombre que exista>'); -- false
--   SELECT public.username_disponible('nadie_xyz_123');           -- true
-- ════════════════════════════════════════════════════════════════
