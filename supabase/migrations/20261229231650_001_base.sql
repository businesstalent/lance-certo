-- Lance Certo - etapa 1 (revisao 3): empresas, perfis e permissoes
-- Sem BEGIN/COMMIT: aplicar como migracao (ou psql -1), que ja usa uma transacao.
create schema app;

create table public.empresas (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(btrim(nome)) between 1 and 200),
  documento text unique check (documento ~ '^([0-9]{11}|[0-9A-Z]{12}[0-9]{2})$'), -- CPF ou CNPJ, sem pontuacao
  situacao text not null default 'ativa' check (situacao in ('ativa','suspensa')),
  criado_em timestamptz not null default now()
);

create table public.membros (
  user_id uuid primary key references auth.users(id) on delete cascade, -- um usuario, uma empresa
  empresa_id uuid not null references public.empresas(id) on delete restrict,
  papel text not null check (papel in ('principal','usuario','limitado')),
  ativo boolean not null default true,
  bloqueado_admin boolean not null default false,
  criado_em timestamptz not null default now(),
  constraint bloqueado_fica_inativo check (not (bloqueado_admin and ativo)) -- bloqueado nao ocupa vaga
);
create index membros_empresa_idx on public.membros(empresa_id, papel) where ativo;
create index membros_empresa_fk_idx on public.membros(empresa_id);

create table public.plataforma_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  criado_em timestamptz not null default now()
);

-- Administrador so vale com segundo fator (MFA) na sessao
create function app.eh_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt()->>'aal','') = 'aal2'
     and exists (select 1 from public.plataforma_admins a where a.user_id = auth.uid())
$$;

create function app.minha_empresa() returns uuid
language sql stable security definer set search_path = '' as $$
  select m.empresa_id from public.membros m join public.empresas e on e.id = m.empresa_id
  where m.user_id = auth.uid() and m.ativo and not m.bloqueado_admin and e.situacao = 'ativa'
$$;

create function app.meu_papel() returns text
language sql stable security definer set search_path = '' as $$
  select m.papel from public.membros m where m.user_id = auth.uid() and m.empresa_id = app.minha_empresa()
$$;

-- Somente LEITURA de lancamentos futuros. Escrita exigira regras proprias.
create function app.pode_ver_lancamento(p_empresa uuid, p_autor uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select app.eh_admin() or coalesce(
    p_empresa = app.minha_empresa() and (app.meu_papel() <> 'limitado' or p_autor = auth.uid()), false)
$$;

create function app.proteger_membro() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (new.empresa_id <> old.empresa_id or new.user_id <> old.user_id) then
    raise exception 'Nao e permitido transferir um membro';
  end if;
  -- Segunda barreira: vale mesmo que uma politica futura fique permissiva demais
  if current_user = 'authenticated'
     and new.bloqueado_admin is distinct from (case when tg_op = 'UPDATE' then old.bloqueado_admin else false end)
     and not app.eh_admin() then
    raise exception 'Somente o administrador altera o bloqueio' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger membros_protecao before insert or update on public.membros
  for each row execute function app.proteger_membro();

-- AFTER: so roda depois que a RLS aprovou a linha, sem revelar dados de outra empresa
create function app.validar_limite_membros() returns trigger
language plpgsql security definer set search_path = '' as $$
declare maximo int; atual int;
begin
  if not new.ativo then return null; end if;
  -- UPDATE sem mudar valor: serializa concorrentes; em REPEATABLE READ/SERIALIZABLE o perdedor recebe 40001.
  -- Nao usar FOR UPDATE aqui: conflita com o bloqueio da chave estrangeira (deadlock).
  update public.empresas set situacao = situacao where id = new.empresa_id;
  maximo := case new.papel when 'principal' then 1 when 'usuario' then 3 else 2 end;
  select count(*) into atual from public.membros
   where empresa_id = new.empresa_id and papel = new.papel and ativo;
  if atual > maximo then
    raise exception 'Limite do perfil % atingido (%)', new.papel, maximo;
  end if;
  return null;
end $$;
create trigger membros_limite after insert or update on public.membros
  for each row execute function app.validar_limite_membros();

-- Permissoes minimas, por coluna
revoke all on public.empresas, public.membros, public.plataforma_admins from public, anon, authenticated;
revoke all on all functions in schema app from public;
grant usage on schema app to authenticated;
grant execute on function app.eh_admin(), app.minha_empresa(), app.meu_papel(),
  app.pode_ver_lancamento(uuid,uuid) to authenticated;
grant select, insert on public.empresas to authenticated;
grant update (nome, documento, situacao) on public.empresas to authenticated; -- sem DELETE: suspender
grant select, insert, delete on public.membros to authenticated;
grant update (papel, ativo, bloqueado_admin) on public.membros to authenticated;
grant all on public.empresas, public.membros, public.plataforma_admins to service_role;

alter table public.empresas enable row level security;
alter table public.membros enable row level security;
alter table public.plataforma_admins enable row level security; -- sem politica: so o servidor

create policy empresas_ver on public.empresas for select to authenticated
  using ((select app.eh_admin()) or id = (select app.minha_empresa()));
create policy empresas_admin on public.empresas for all to authenticated
  using ((select app.eh_admin())) with check ((select app.eh_admin()));

create policy membros_ver on public.membros for select to authenticated
  using ((select app.eh_admin()) or user_id = (select auth.uid())
         or (empresa_id = (select app.minha_empresa()) and (select app.meu_papel()) <> 'limitado'));
create policy membros_admin on public.membros for all to authenticated
  using ((select app.eh_admin())) with check ((select app.eh_admin()));
create policy membros_principal on public.membros for update to authenticated
  using (empresa_id = (select app.minha_empresa()) and (select app.meu_papel()) = 'principal'
         and papel <> 'principal' and not bloqueado_admin)
  with check (empresa_id = (select app.minha_empresa()) and (select app.meu_papel()) = 'principal'
         and papel <> 'principal' and not bloqueado_admin);
