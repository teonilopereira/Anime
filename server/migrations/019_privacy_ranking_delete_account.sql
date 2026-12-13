-- ════════════════════════════════════════════════════════════════
-- 019: privacidad del ranking y borrado de cuenta
--
-- 1. get_ranking_profiles() se puede llamar sin sesión (anon) y devolvía
--    display_name y photo_url de TODOS los perfiles. Para quien entró con
--    Google eso es su nombre y apellido reales y su foto, aunque tenga el
--    perfil privado. Ahora, para un perfil privado, display_name y
--    photo_url salen en NULL (el cliente ya cae a username y a las
--    iniciales). Quien mira su propia fila la sigue viendo completa.
--    No cambia quién aparece ni el orden: solo qué datos se muestran.
--
-- 2. delete_my_account(): la política de privacidad promete que cada
--    persona puede borrar su cuenta desde Configuración, pero no había
--    forma. Borra la fila de auth.users del que llama; todo lo demás
--    (profiles, item_states, progress_keys, comments, comment_likes,
--    user_activity_log, push_*, user_game_state) cae por ON DELETE
--    CASCADE. Los archivos del bucket avatars no los puede borrar SQL
--    (Storage lo bloquea): el cliente los borra antes con la API de
--    Storage (js/pages/configuracion.js).
--
-- Idempotente. Ejecutar en Supabase → SQL Editor.
-- ════════════════════════════════════════════════════════════════

-- 1. Ranking: mismo tipo de retorno que 015, así alcanza con REPLACE.
CREATE OR REPLACE FUNCTION public.get_ranking_profiles(
    p_limit  INT DEFAULT 50,
    p_offset INT DEFAULT 0
) RETURNS TABLE (
    id           UUID,
    username     TEXT,
    display_name TEXT,
    photo_url    TEXT,
    level        INT,
    exp          INT,
    apodo        TEXT,
    is_public    BOOLEAN
) LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public AS $$
DECLARE
    v_limit  INT := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
    v_offset INT := GREATEST(COALESCE(p_offset, 0), 0);
    v_uid    UUID := auth.uid();
BEGIN
    RETURN QUERY
    SELECT
        p.id,
        p.username,
        CASE WHEN p.is_public OR p.id = v_uid THEN p.display_name END,
        CASE WHEN p.is_public OR p.id = v_uid THEN p.photo_url END,
        p.level,
        p.exp,
        p.apodo,
        p.is_public
    FROM public.profiles p
    ORDER BY p.level DESC, p.exp DESC, p.total_likes DESC, p.id
    LIMIT v_limit OFFSET v_offset;
END;
$$;

-- 2. Borrar la propia cuenta.
CREATE OR REPLACE FUNCTION public.delete_my_account()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Tenés que iniciar sesión para borrar tu cuenta';
    END IF;
    DELETE FROM auth.users WHERE id = v_uid;
END;
$$;

REVOKE ALL ON FUNCTION public.delete_my_account() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.delete_my_account() FROM anon;
GRANT EXECUTE ON FUNCTION public.delete_my_account() TO authenticated;
