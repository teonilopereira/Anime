-- ════════════════════════════════════════════════════════════════
-- 021: reportar comentarios y ocultarlos
--
-- Hasta ahora un comentario ofensivo o con spoiler sin marcar quedaba
-- a la vista hasta que su autor lo borrara: nadie más podía hacer nada.
--
-- 1. comment_reports: cualquiera con sesión puede reportar un comentario
--    ajeno una sola vez, con un motivo (spam, ofensivo, spoiler, otro).
--    Cada uno ve solo sus propios reportes.
--
-- 2. comments.hidden_at: cuando un comentario junta 3 reportes de
--    personas distintas se oculta solo. Un comentario oculto deja de
--    verse para todos menos para su autor (que lo puede editar o borrar).
--    El cliente no puede escribir hidden_at (los GRANT por columna de 017
--    no la incluyen): lo pone el trigger o un administrador.
--
-- Para moderar a mano desde Supabase → Table Editor:
--   - ver los reportes:   tabla comment_reports
--   - ocultar uno:        UPDATE comments SET hidden_at = NOW() WHERE id = '...';
--   - volver a mostrarlo: UPDATE comments SET hidden_at = NULL  WHERE id = '...';
--
-- Idempotente. Ejecutar en Supabase → SQL Editor ANTES de publicar el
-- botón "Reportar" (si no, el botón avisa que no se pudo enviar).
-- ════════════════════════════════════════════════════════════════

-- 1. Columna para ocultar
ALTER TABLE public.comments ADD COLUMN IF NOT EXISTS hidden_at TIMESTAMPTZ;

-- 2. Lectura: los ocultos solo los ve su autor
DROP POLICY IF EXISTS "comments: read" ON public.comments;
CREATE POLICY "comments: read" ON public.comments
    FOR SELECT USING (hidden_at IS NULL OR (SELECT auth.uid()) = user_id);

-- 3. Reportes
CREATE TABLE IF NOT EXISTS public.comment_reports (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    comment_id  UUID NOT NULL REFERENCES public.comments(id) ON DELETE CASCADE,
    reporter_id UUID NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
    reason      TEXT NOT NULL CHECK (reason IN ('spam', 'ofensivo', 'spoiler', 'otro')),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (comment_id, reporter_id)
);

CREATE INDEX IF NOT EXISTS idx_comment_reports_comment ON public.comment_reports (comment_id);

ALTER TABLE public.comment_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "comment_reports: insert own" ON public.comment_reports;
DROP POLICY IF EXISTS "comment_reports: select own" ON public.comment_reports;

-- No se puede reportar un comentario propio.
CREATE POLICY "comment_reports: insert own" ON public.comment_reports
    FOR INSERT TO authenticated
    WITH CHECK (
        reporter_id = (SELECT auth.uid())
        AND NOT EXISTS (
            SELECT 1 FROM public.comments c
            WHERE c.id = comment_id AND c.user_id = (SELECT auth.uid())
        )
    );

CREATE POLICY "comment_reports: select own" ON public.comment_reports
    FOR SELECT TO authenticated
    USING (reporter_id = (SELECT auth.uid()));

REVOKE ALL ON public.comment_reports FROM anon;
REVOKE UPDATE, DELETE ON public.comment_reports FROM authenticated;
GRANT SELECT, INSERT ON public.comment_reports TO authenticated;

-- 4. Ocultar solo al llegar a 3 reportes de personas distintas
CREATE OR REPLACE FUNCTION public.hide_reported_comment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
    v_total int;
BEGIN
    SELECT count(DISTINCT reporter_id) INTO v_total
    FROM public.comment_reports
    WHERE comment_id = NEW.comment_id;

    IF v_total >= 3 THEN
        UPDATE public.comments
        SET hidden_at = NOW()
        WHERE id = NEW.comment_id AND hidden_at IS NULL;
    END IF;

    RETURN NEW;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.hide_reported_comment() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_comment_reports_hide ON public.comment_reports;
CREATE TRIGGER trg_comment_reports_hide
    AFTER INSERT ON public.comment_reports
    FOR EACH ROW EXECUTE FUNCTION public.hide_reported_comment();
