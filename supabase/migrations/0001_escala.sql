-- Escala São Tarcísio: esquema inicial.
-- Todas as tabelas guardam dados de crianças: só quem está em "editores" lê ou escreve.

create table public.editores (
  user_id uuid primary key references auth.users (id) on delete cascade,
  criado_em timestamptz not null default now()
);

create table public.pessoas (
  id uuid primary key default gen_random_uuid(),
  grupo text not null check (grupo in ('coroinha', 'acolito')),
  nome text not null check (btrim(nome) <> ''),
  responsavel text not null default '',
  contato text not null default '',
  nascimento date,
  alergia text not null default '',
  naveta text check (naveta in ('sim', 'nao', 'a_confirmar')),
  observacoes text not null default '',
  restricoes text[] not null default '{}'
    check (restricoes <@ array['semana', 'sexta', 'sabado_noite', 'domingo_manha', 'domingo_noite']::text[]),
  datas_bloqueadas date[] not null default '{}',
  ativo boolean not null default true,
  criado_em timestamptz not null default now(),
  unique (id, grupo)
);
create unique index pessoas_nome_unico on public.pessoas (grupo, lower(nome));

create table public.pares (
  pessoa_a uuid not null references public.pessoas (id) on delete cascade,
  pessoa_b uuid not null references public.pessoas (id) on delete cascade,
  primary key (pessoa_a, pessoa_b),
  check (pessoa_a < pessoa_b)
);
create index pares_pessoa_b on public.pares (pessoa_b);

create table public.missas (
  id uuid primary key default gen_random_uuid(),
  data date not null,
  hora time not null,
  local text not null default 'Paróquia Santa Luzia',
  evento text,
  observacao text,
  cor text check (cor in ('verde', 'roxo', 'azul', 'dourado', 'preto', 'vermelho', 'rosa')),
  vagas_acolitos smallint not null default 0 check (vagas_acolitos between 0 and 30),
  criado_em timestamptz not null default now()
);
create index missas_data on public.missas (data, hora);

create table public.escalacoes (
  missa_id uuid not null references public.missas (id) on delete cascade,
  grupo text not null,
  posicao smallint not null check (posicao >= 0 and (grupo <> 'coroinha' or posicao < 4)),
  pessoa_id uuid not null,
  primary key (missa_id, grupo, posicao),
  -- A chave composta impede colocar um acólito numa vaga de coroinha, e vice-versa.
  foreign key (pessoa_id, grupo) references public.pessoas (id, grupo)
);
create index escalacoes_pessoa on public.escalacoes (pessoa_id);

create function public.eh_editor() returns boolean
language sql stable security invoker set search_path = ''
as $$
  select exists (select 1 from public.editores e where e.user_id = (select auth.uid()));
$$;

alter table public.editores enable row level security;
alter table public.pessoas enable row level security;
alter table public.pares enable row level security;
alter table public.missas enable row level security;
alter table public.escalacoes enable row level security;

create policy "cada um ve o proprio registro" on public.editores
  for select to authenticated using (user_id = (select auth.uid()));
create policy "editores" on public.pessoas
  for all to authenticated using ((select public.eh_editor())) with check ((select public.eh_editor()));
create policy "editores" on public.pares
  for all to authenticated using ((select public.eh_editor())) with check ((select public.eh_editor()));
create policy "editores" on public.missas
  for all to authenticated using ((select public.eh_editor())) with check ((select public.eh_editor()));
create policy "editores" on public.escalacoes
  for all to authenticated using ((select public.eh_editor())) with check ((select public.eh_editor()));

-- Troca todos os dados de uma vez: se qualquer linha falhar, nada muda.
create function public.importar_dados(dados jsonb) returns void
language plpgsql security invoker set search_path = ''
as $$
begin
  if not public.eh_editor() then
    raise exception 'sem permissao' using errcode = '42501';
  end if;
  delete from public.escalacoes where true;
  delete from public.pares where true;
  delete from public.missas where true;
  delete from public.pessoas where true;

  insert into public.pessoas (id, grupo, nome, responsavel, contato, nascimento, alergia, naveta, observacoes, restricoes, datas_bloqueadas, ativo)
  select x.id, x.grupo, x.nome, coalesce(x.responsavel, ''), coalesce(x.contato, ''), x.nascimento, coalesce(x.alergia, ''), x.naveta,
         coalesce(x.observacoes, ''), coalesce(x.restricoes, '{}'), coalesce(x.datas_bloqueadas, '{}'), coalesce(x.ativo, true)
  from jsonb_to_recordset(dados -> 'pessoas') as x(
    id uuid, grupo text, nome text, responsavel text, contato text, nascimento date, alergia text,
    naveta text, observacoes text, restricoes text[], datas_bloqueadas date[], ativo boolean);

  insert into public.missas (id, data, hora, local, evento, observacao, cor, vagas_acolitos)
  select x.id, x.data, x.hora, x.local, x.evento, x.observacao, x.cor, coalesce(x.vagas_acolitos, 0)
  from jsonb_to_recordset(dados -> 'missas') as x(
    id uuid, data date, hora time, local text, evento text, observacao text, cor text, vagas_acolitos smallint);

  insert into public.pares (pessoa_a, pessoa_b)
  select x.pessoa_a, x.pessoa_b
  from jsonb_to_recordset(dados -> 'pares') as x(pessoa_a uuid, pessoa_b uuid);

  insert into public.escalacoes (missa_id, grupo, posicao, pessoa_id)
  select x.missa_id, x.grupo, x.posicao, x.pessoa_id
  from jsonb_to_recordset(dados -> 'escalacoes') as x(missa_id uuid, grupo text, posicao smallint, pessoa_id uuid);
end;
$$;

-- Toca no banco sem devolver dado nenhum, para o projeto gratuito não pausar por inatividade.
create function public.ping() returns integer
language sql stable security invoker set search_path = ''
as $$ select 1; $$;

revoke all on public.editores, public.pessoas, public.pares, public.missas, public.escalacoes from anon, authenticated;
grant select on public.editores to authenticated;
grant select, insert, update, delete on public.pessoas, public.pares, public.missas, public.escalacoes to authenticated;

revoke execute on function public.eh_editor(), public.importar_dados(jsonb), public.ping() from public, anon, authenticated;
grant execute on function public.eh_editor(), public.importar_dados(jsonb) to authenticated;
grant execute on function public.ping() to anon, authenticated;
