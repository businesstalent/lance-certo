-- REVERSAO DA ETAPA 1. APAGA DEFINITIVAMENTE:
--   public.empresas, public.membros, public.plataforma_admins (todas as linhas)
--   e o esquema app (funcoes). NAO apaga as contas em auth.users.
-- Faca backup antes. Se houver dados, o script PARA; para prosseguir, execute na mesma transacao:
--   set local lancecerto.confirmar_exclusao = 'sim';
-- Sem CASCADE: se uma etapa posterior depender destes objetos, o script falha em vez de apaga-la.
do $$
declare n bigint;
begin
  select (select count(*) from public.empresas) + (select count(*) from public.membros)
       + (select count(*) from public.plataforma_admins) into n;
  if n > 0 and coalesce(current_setting('lancecerto.confirmar_exclusao', true),'') <> 'sim' then
    raise exception 'Reversao bloqueada: existem % registros. Leia o cabecalho.', n;
  end if;
end $$;
drop table public.membros;
drop table public.plataforma_admins;
drop table public.empresas;
drop function app.pode_ver_lancamento(uuid,uuid);
drop function app.meu_papel();
drop function app.minha_empresa();
drop function app.eh_admin();
drop function app.validar_limite_membros();
drop function app.proteger_membro();
drop schema app;
