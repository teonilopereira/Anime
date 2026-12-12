-- ════════════════════════════════════════════════════════════════
-- 017: cerrar los avisos de seguridad de Supabase (12-dic-2026)
--
-- 1. Comentarios: el cliente podía escribir cualquier columna.
--    authenticated tenía INSERT/UPDATE sobre todas las columnas de
--    comments (RLS solo limita la fila). Desde la consola alguien podía
--    crear su comentario con likes_count = 99999, cambiarle created_at o
--    moverlo a otro anime. Ahora solo puede escribir lo que la app manda
--    (addComment / editComment en api/supabase-client.js).
--    likes_count lo mantiene únicamente el trigger de comment_likes.
--
--    Se agrega también la columna spoiler (lo mismo que 006, idempotente):
--    006 nunca se aplicó y addComment manda spoiler, así que todo
--    comentario nuevo fallaba con "No se pudo guardar el comentario".
--    El GRANT por columna de abajo la necesita.
--
-- 2. Catálogo compartido: cualquiera con sesión podía pisar el título,
--    la portada o la info de un ítem para todos. save_item_state_v2/v3
--    (y v4 de 016) hacen ON CONFLICT DO UPDATE con lo que manda el
--    cliente; esos datos se ven en Mis Listas de todos y en el muro.
--    Un trigger BEFORE UPDATE hace que, cuando el pedido viene de un
--    usuario (rol anon o authenticated del JWT), solo se puedan completar
--    campos vacíos. status sí se puede actualizar (emisión → finalizado).
--    Igual que upsert_catalog_item desde antes. Desde el SQL Editor o con
--    service_role (sin JWT de usuario) se sigue pudiendo corregir todo.
--    Cubre v2, v3, v4 y cualquier versión futura sin tocarlas.
--
-- 3. Limpieza de permisos que RLS ya bloqueaba:
--    * catalog_items: anon/authenticated tenían INSERT/UPDATE (no hay
--      política que lo permita, pero no tienen por qué tenerlos).
--    * comments: anon tenía INSERT/UPDATE.
--    * update_comment_likes_count(): EXECUTE quedó en PUBLIC. Es función
--      de trigger (no se puede llamar como RPC), pero el aviso 0028 la marca.
--
-- No toca: get_activity_feed / get_public_profile / get_ranking_profiles /
-- get_profiles_by_ids (son públicas a propósito), add_user_exp (el cliente
-- la llama; 012 ya le puso topes), push_sent (sin políticas a propósito:
-- solo la usa service_role) ni pg_net en public (moverla obliga a borrar y
-- recrear la extensión, que usa el cron de avisos de episodios).
--
-- Idempotente. Requiere 009 (likes_count / comment_likes).
-- Ejecutar en Supabase → SQL Editor.
-- ════════════════════════════════════════════════════════════════

-- ── 1. Comentarios ──────────────────────────────────────────────
ALTER TABLE public.comments
    ADD COLUMN IF NOT EXISTS spoiler BOOLEAN NOT NULL DEFAULT false;

REVOKE INSERT, UPDATE ON public.comments FROM anon, authenticated;
-- El REVOKE de tabla no saca permisos dados por columna.
REVOKE INSERT (id, user_id, category, item_id, body, parent_id, created_at,
               updated_at, ref_type, ref_number, likes_count, spoiler)
    ON public.comments FROM anon, authenticated;
REVOKE UPDATE (id, user_id, category, item_id, body, parent_id, created_at,
               updated_at, ref_type, ref_number, likes_count, spoiler)
    ON public.comments FROM anon, authenticated;

GRANT INSERT (user_id, category, item_id, body, parent_id, ref_type, ref_number, spoiler)
    ON public.comments TO authenticated;
GRANT UPDATE (body, updated_at)
    ON public.comments TO authenticated;

-- ── 2. Catálogo: un usuario solo completa campos vacíos ─────────
CREATE OR REPLACE FUNCTION public.catalog_items_keep_shared_fields()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
    -- auth.role() lee el rol del JWT del pedido. Vacío = SQL Editor,
    -- cron o service_role sin usuario: se permite corregir todo.
    IF COALESCE(auth.role(), '') IN ('anon', 'authenticated') THEN
        NEW.category := OLD.category;
        NEW.id       := OLD.id;
        NEW.titulo   := COALESCE(NULLIF(OLD.titulo, ''), NEW.titulo);
        NEW.img      := COALESCE(NULLIF(OLD.img, ''),    NEW.img);
        NEW.info     := COALESCE(NULLIF(OLD.info, ''),   NEW.info);
    END IF;
    RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.catalog_items_keep_shared_fields() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_catalog_items_keep_shared_fields ON public.catalog_items;
CREATE TRIGGER trg_catalog_items_keep_shared_fields
    BEFORE UPDATE ON public.catalog_items
    FOR EACH ROW EXECUTE FUNCTION public.catalog_items_keep_shared_fields();

-- ── 3. Permisos sobrantes ───────────────────────────────────────
REVOKE INSERT, UPDATE, DELETE ON public.catalog_items FROM anon, authenticated;
REVOKE INSERT (category, id, titulo, img, info, status, created_at, updated_at)
    ON public.catalog_items FROM anon, authenticated;
REVOKE UPDATE (category, id, titulo, img, info, status, created_at, updated_at)
    ON public.catalog_items FROM anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.update_comment_likes_count() FROM PUBLIC, anon, authenticated;
