-- =============================================================
-- Basquet tracker — Diario del partido (EBDLM)
-- Copiá y pegá este archivo en Supabase Dashboard → SQL Editor.
-- Idempotente: se puede correr varias veces sin romper nada.
-- =============================================================

-- Un row por partido con la crónica generada para "El Básquet de los Martes".
-- Los números (podio, gráfico, planillas) NO se guardan: se calculan siempre
-- desde `plays`. Acá solo vive el texto, que es lo que cuesta generar.
create table if not exists public.match_reports (
    match_id       uuid primary key references public.matches(id) on delete cascade,
    titular        text  not null,
    bajada         text  not null,
    clima          text,
    subtitulo      text,
    -- Párrafos de la crónica, en orden (array de strings).
    parrafos       jsonb not null default '[]'::jsonb,
    -- Antes de qué párrafo (índice) va el subtítulo.
    subtitulo_idx  integer,
    destacado      text,
    -- Declaraciones cargadas a mano: [{ "autor": "Seba", "texto": "..." }]
    declaraciones  jsonb not null default '[]'::jsonb,
    -- 'ia' si la escribió Claude, 'plantilla' si es el texto automático de respaldo.
    origen         text  not null default 'ia' check (origen in ('ia','plantilla')),
    created_at     timestamptz not null default now(),
    updated_at     timestamptz not null default now()
);

alter table public.match_reports enable row level security;

drop policy if exists "match_reports_authed_all" on public.match_reports;
create policy "match_reports_authed_all" on public.match_reports
    for all to authenticated using (true) with check (true);
