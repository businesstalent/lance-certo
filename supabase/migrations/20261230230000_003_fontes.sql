-- Etapa 3: fontes em sequencia. Imagem externa por link; Open Food Facts em tabela separada (licenca ODbL).
alter table public.produtos add column imagem_externa text;
create table public.produtos_off (
  gtin text primary key check (gtin ~ '^[0-9]{14}$'),
  nome text not null, marca text, conteudo text, categoria text, imagem_externa text,
  dados jsonb not null, obtido_em timestamptz not null default now()
);
revoke all on public.produtos_off from public, anon, authenticated;
grant all on public.produtos_off to service_role;
alter table public.produtos_off enable row level security; -- somente servidor
