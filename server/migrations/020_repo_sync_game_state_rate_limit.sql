-- ════════════════════════════════════════════════════════════════
-- 020: traer al repositorio dos piezas que ya existen en Supabase
--
-- La base tiene dos cosas que no estaban en ningún archivo del repo
-- (se crearon a mano desde el SQL Editor). Si hubiera que rearmar la
-- base desde schema.sql y las migraciones, faltarían:
--
-- 1. user_game_state: una fila por usuario con la racha, las misiones y
--    los retos (columna data jsonb). Ahora la usa js/core/game-sync.js.
--    RLS: cada uno ve y escribe solo su fila. El CHECK limita el tamaño
--    para que nadie llene la base con una fila gigante.
--
-- 2. Límite de comentarios: el trigger trg_comments_rate_limit rechaza
--    un comentario si el mismo usuario comentó hace menos de 5 segundos
--    o si ya dejó 30 en la última hora.
--
-- Copiado tal cual está hoy en la base (15-dic-2026). Idempotente:
-- aplicarlo sobre la base actual no cambia nada.
-- Ejecutar en Supabase → SQL Editor.
-- ════════════════════════════════════════════════════════════════

-- 1. user_game_state
CREATE TABLE IF NOT EXISTS public.user_game_state (
    user_id    UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    data       JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'user_game_state_data_size'
          AND conrelid = 'public.user_game_state'::regclass
    ) THEN
        ALTER TABLE public.user_game_state
            ADD CONSTRAINT user_game_state_data_size CHECK (pg_column_size(data) < 65536);
    END IF;
END $$;

ALTER TABLE public.user_game_state ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "game_state: select own" ON public.user_game_state;
DROP POLICY IF EXISTS "game_state: insert own" ON public.user_game_state;
DROP POLICY IF EXISTS "game_state: update own" ON public.user_game_state;
DROP POLICY IF EXISTS "game_state: delete own" ON public.user_game_state;

CREATE POLICY "game_state: select own" ON public.user_game_state
    FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "game_state: insert own" ON public.user_game_state
    FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "game_state: update own" ON public.user_game_state
    FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY "game_state: delete own" ON public.user_game_state
    FOR DELETE USING (auth.uid() = user_id);

-- 2. Límite de comentarios
CREATE OR REPLACE FUNCTION public.enforce_comment_rate_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
    v_ultimo     timestamptz;
    v_ultima_hora int;
BEGIN
    SELECT max(created_at) INTO v_ultimo
    FROM public.comments
    WHERE user_id = NEW.user_id;

    IF v_ultimo IS NOT NULL AND v_ultimo > NOW() - INTERVAL '5 seconds' THEN
        RAISE EXCEPTION 'Espera unos segundos antes de comentar de nuevo';
    END IF;

    SELECT count(*) INTO v_ultima_hora
    FROM public.comments
    WHERE user_id = NEW.user_id
      AND created_at > NOW() - INTERVAL '1 hour';

    IF v_ultima_hora >= 30 THEN
        RAISE EXCEPTION 'Alcanzaste el limite de comentarios por hora';
    END IF;

    RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_comments_rate_limit ON public.comments;
CREATE TRIGGER trg_comments_rate_limit
    BEFORE INSERT ON public.comments
    FOR EACH ROW EXECUTE FUNCTION public.enforce_comment_rate_limit();
