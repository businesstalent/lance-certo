-- Etapa 4: pesquisa publica (sem login) e busca por descricao sem acentos
create extension if not exists unaccent with schema extensions;
alter table public.consultas alter column empresa_id drop not null;
alter table public.consultas alter column user_id drop not null;
create table public.acessos_publicos (
  id bigint generated always as identity primary key,
  origem text not null, criado_em timestamptz not null default now()
);
create index acessos_publicos_idx on public.acessos_publicos(origem, criado_em);
revoke all on public.acessos_publicos from public, anon, authenticated;
grant all on public.acessos_publicos to service_role;
alter table public.acessos_publicos enable row level security; -- somente servidor

create function public.buscar_produtos(termo text)
returns table (gtin text, nome text, marca text, conteudo text, imagem_path text, imagem_externa text, fonte text)
language sql stable set search_path = '' as $$
  with palavras as (
    select extensions.unaccent(lower(p)) as p from regexp_split_to_table(regexp_replace(termo, '[%_\\]', ' ', 'g'), '\s+') p where p <> ''
  ), todos as (
    select gtin, nome, marca, conteudo, imagem_path, imagem_externa, fonte from public.produtos
    union all
    select o.gtin, o.nome, o.marca, o.conteudo, null, o.imagem_externa, 'openfoodfacts' from public.produtos_off o
    where not exists (select 1 from public.produtos c where c.gtin = o.gtin)
  )
  select * from todos t
  where exists (select 1 from palavras)
    and not exists (select 1 from palavras w where extensions.unaccent(lower(t.nome || ' ' || coalesce(t.marca,''))) not like '%' || w.p || '%')
  order by length(t.nome) limit 10
$$;
revoke all on function public.buscar_produtos(text) from public, anon, authenticated;
grant execute on function public.buscar_produtos(text) to service_role;
