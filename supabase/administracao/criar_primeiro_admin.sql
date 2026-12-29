-- Rodar UMA vez, no SQL Editor do painel. Antes: criar a conta pelo painel e copiar o UUID dela.
-- Nunca localizar por e-mail: outra pessoa poderia ter registrado o endereco primeiro.
do $$
declare alvo uuid := '00000000-0000-0000-0000-000000000000'; -- TROQUE pelo UUID
begin
  lock table public.plataforma_admins in exclusive mode;
  if exists (select 1 from public.plataforma_admins) then
    raise exception 'Ja existe administrador';
  end if;
  if not exists (select 1 from auth.users where id = alvo and email_confirmed_at is not null) then
    raise exception 'Conta inexistente ou e-mail nao confirmado';
  end if;
  insert into public.plataforma_admins(user_id) values (alvo);
end $$;
