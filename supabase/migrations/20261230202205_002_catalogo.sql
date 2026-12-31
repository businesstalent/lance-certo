-- Lance Certo - etapa 2: catalogo, historico de consultas e imagens
create table public.produtos (
  gtin text primary key check (gtin ~ '^[0-9]{14}$'),
  nome text not null check (length(nome) between 1 and 300),
  marca text, fabricante text, categoria text, conteudo text, unidade text,
  ncm text, cest text, imagem_path text,
  fonte text not null,
  completude text not null default 'parcial' check (completude in ('parcial','completo')),
  validacao text not null default 'nao_validado' check (validacao in ('nao_validado','validado')),
  criado_em timestamptz not null default now()
);
create index produtos_nome_idx on public.produtos (lower(nome));

create table public.produto_fontes (
  id bigint generated always as identity primary key,
  gtin text not null references public.produtos(gtin) on delete cascade,
  fonte text not null, dados jsonb not null,
  obtido_em timestamptz not null default now()
);
create index produto_fontes_gtin_idx on public.produto_fontes(gtin);

create table public.consultas (
  id bigint generated always as identity primary key,
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  user_id uuid not null,
  gtin text not null,
  fonte text not null,
  resultado text not null,
  http_status int,
  criado_em timestamptz not null default now()
);
create index consultas_fonte_dia_idx on public.consultas(fonte, criado_em);
create index consultas_gtin_idx on public.consultas(gtin, criado_em);
create index consultas_empresa_idx on public.consultas(empresa_id, criado_em);

revoke all on public.produtos, public.produto_fontes, public.consultas from public, anon, authenticated;
grant select on public.produtos, public.consultas to authenticated;
grant all on public.produtos, public.produto_fontes, public.consultas to service_role;

alter table public.produtos enable row level security;
alter table public.produto_fontes enable row level security; -- somente servidor
alter table public.consultas enable row level security;

create policy produtos_ver on public.produtos for select to authenticated
  using ((select app.minha_empresa()) is not null or (select app.eh_admin()));
create policy consultas_ver on public.consultas for select to authenticated
  using (app.pode_ver_lancamento(empresa_id, user_id));

insert into storage.buckets (id, name, public) values ('produtos','produtos', false) on conflict (id) do nothing;
