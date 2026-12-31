-- Testes de acesso da etapa 2. Termina em ROLLBACK.
begin;
insert into auth.users(id) values ('00000000-0000-0000-0000-000000000021'),('00000000-0000-0000-0000-000000000022'),('00000000-0000-0000-0000-000000000023');
insert into public.empresas(id,nome) values ('cccccccc-0000-0000-0000-000000000000','C'),('dddddddd-0000-0000-0000-000000000000','D');
insert into public.membros(user_id,empresa_id,papel) values ('00000000-0000-0000-0000-000000000021','cccccccc-0000-0000-0000-000000000000','principal'),('00000000-0000-0000-0000-000000000022','dddddddd-0000-0000-0000-000000000000','principal');
insert into public.produtos(gtin,nome,fonte) values ('07896116900029','Teste','oscbr');
insert into public.consultas(empresa_id,user_id,gtin,fonte,resultado) values ('cccccccc-0000-0000-0000-000000000000','00000000-0000-0000-0000-000000000021','07896116900029','oscbr','encontrado');
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000022"}',true);
set local role authenticated;
do $t$ begin
  if (select count(*) from public.produtos)<>1 then raise exception 'FALHOU: membro ve catalogo'; end if;
  if (select count(*) from public.consultas)<>0 then raise exception 'FALHOU: historico de outra empresa visivel'; end if;
  begin insert into public.produtos(gtin,nome,fonte) values ('00000000000000','x','x'); raise exception 'FALHOU: gravou no catalogo';
  exception when insufficient_privilege then null; end;
  begin perform 1 from public.produto_fontes; raise exception 'FALHOU: leu dados brutos';
  exception when insufficient_privilege then null; end;
end $t$;
reset role;
select set_config('request.jwt.claims','{"sub":"00000000-0000-0000-0000-000000000023"}',true);
set local role authenticated;
do $t$ begin if (select count(*) from public.produtos)<>0 then raise exception 'FALHOU: conta sem empresa ve catalogo'; end if; end $t$;
reset role;
set local role anon;
do $t$ begin begin perform 1 from public.produtos; raise exception 'FALHOU: visitante le catalogo';
  exception when insufficient_privilege then null; end; end $t$;
reset role;
select 'TODOS OS TESTES PASSARAM' as resultado;
rollback;
