-- ════════════════════════════════════════════════════════════════
-- 022: mascota en el perfil público y en el ranking
--
-- 1. profiles.mascot guarda el id del personaje elegido (p. ej. 'kitsune').
--    Solo letras minúsculas, 2 a 20. Cada uno puede cambiar la suya
--    (se suma a los GRANT UPDATE por columna de 012).
--
-- 2. get_profile_mascots(ids) devuelve la mascota de una lista de perfiles
--    (máximo 100), para el ranking y la página de perfil. Respeta la
--    privacidad: de un perfil privado solo la ve su dueño.
--
-- 3. get_public_mascot(username) devuelve la mascota de un perfil público
--    (para usuario.html?u=…, donde no se conoce el id). No cambia
--    get_ranking_profiles ni get_public_profile.
--
-- Si esta migración no está aplicada, el sitio sigue igual: el cliente
-- ignora el error y no muestra mascotas.
--
-- Idempotente. Ejecutar en Supabase → SQL Editor.
-- ════════════════════════════════════════════════════════════════

-- 1. Columna y permiso de escritura.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS mascot TEXT;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'profiles_mascot_format' AND conrelid = 'public.profiles'::regclass
    ) THEN
        ALTER TABLE public.profiles
            ADD CONSTRAINT profiles_mascot_format
            CHECK (mascot IS NULL OR mascot ~ '^[a-z]{2,20}$');
    END IF;
END $$;

GRANT UPDATE (mascot) ON public.profiles TO authenticated;

-- 2. Mascotas de varios perfiles a la vez.
CREATE OR REPLACE FUNCTION public.get_profile_mascots(p_ids UUID[])
RETURNS TABLE (
    id     UUID,
    mascot TEXT
) LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
    SELECT p.id, p.mascot
    FROM public.profiles p
    WHERE p.id = ANY (p_ids[1:100])
      AND p.mascot IS NOT NULL
      AND (p.is_public IS TRUE OR p.id = auth.uid());
$$;

REVOKE ALL ON FUNCTION public.get_profile_mascots(UUID[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_profile_mascots(UUID[]) TO anon, authenticated;

-- 3. Mascota de un perfil público, por nombre de usuario.
CREATE OR REPLACE FUNCTION public.get_public_mascot(p_username TEXT)
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public AS $$
    -- Mismo criterio que get_public_profile (013): sin distinguir mayúsculas
    -- y, si hubiera dos iguales, el más antiguo.
    SELECT p.mascot
    FROM public.profiles p
    WHERE p_username IS NOT NULL
      AND length(p_username) <= 128
      AND lower(p.username) = lower(btrim(p_username))
      AND p.is_public IS TRUE
    ORDER BY p.created_at ASC
    LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_public_mascot(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_mascot(TEXT) TO anon, authenticated;
