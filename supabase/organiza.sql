-- Metas do Organiza (Painel de Estudos, js/estudos.organiza.js): uma linha por meta do curso e uma por
-- atividade dela, com o que foi feito (registros), os entendimentos e o item do edital ligado.
-- Rode no SQL Editor do Supabase. Pode rodar de novo.

create table if not exists public.curso_metas (
  id text primary key,
  curso text not null default 'organiza',
  edital_id text,
  nome text not null,
  inicio date not null,
  prazo date not null,
  concluida_em date,
  criado_em timestamptz not null default now(),
  dono uuid not null default auth.uid() references auth.users (id) on delete cascade
);
create index if not exists curso_metas_dono_idx on public.curso_metas (dono, edital_id);

create table if not exists public.curso_atividades (
  id text primary key,
  meta_id text not null references public.curso_metas (id) on delete cascade,
  ordem integer not null default 0,
  nome text not null,
  tipo text,                               -- diagnostico, embasamento, fixacao, revisao, simulado, outro
  prioridade text not null default 'A',    -- A (essencial), B ou C
  minutos_previstos integer,
  link text,
  disciplina_id text,
  topico_id text,                          -- item do edital
  subtopico_id text,                       -- assunto (opcional)
  registros jsonb not null default '[]',   -- [{ id, data, minutos, feitas, certas, sessao_id }]
  entendimentos jsonb not null default '[]', -- [{ id, data, texto, no_resumo }]
  concluida_em date,
  dono uuid not null default auth.uid() references auth.users (id) on delete cascade
);
create index if not exists curso_atividades_meta_idx on public.curso_atividades (meta_id);
create index if not exists curso_atividades_dono_idx on public.curso_atividades (dono);

-- Caderno de Erros: de onde veio a questão (vazio = TEC) e a atividade em que o erro aconteceu
alter table public.erros add column if not exists origem text;
alter table public.erros add column if not exists atividade_id text;

alter table public.curso_metas enable row level security;
drop policy if exists cada_um_o_seu on public.curso_metas;
create policy cada_um_o_seu on public.curso_metas
  for all to authenticated
  using (dono = (select auth.uid()))
  with check (dono = (select auth.uid()));

alter table public.curso_atividades enable row level security;
drop policy if exists cada_um_o_seu on public.curso_atividades;
create policy cada_um_o_seu on public.curso_atividades
  for all to authenticated
  using (dono = (select auth.uid()))
  with check (dono = (select auth.uid()));

-- Conferência: duas linhas, com rls = true e a política cada_um_o_seu
select c.relname as tabela, c.relrowsecurity as rls, p.policyname as politica
from pg_class c
left join pg_policies p on p.schemaname = 'public' and p.tablename = c.relname
where c.relnamespace = 'public'::regnamespace and c.relname in ('curso_metas', 'curso_atividades');
