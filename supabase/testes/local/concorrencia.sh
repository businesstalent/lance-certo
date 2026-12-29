#!/usr/bin/env bash
# Duas transacoes disputam a ULTIMA vaga de cada perfil. SOMENTE em PostgreSQL local descartavel:
# cria e apaga o banco lc_concorrencia. Uso: PGHOST=... PGUSER=postgres bash concorrencia.sh [migracao.sql]
set -u
cd "$(dirname "$0")"
MIG="${1:-../../migrations/20261229231650_001_base.sql}"
case "${PGHOST:-}" in *supabase*) echo "Nao rode no Supabase"; exit 2;; esac
DB=lc_concorrencia; T=$(mktemp -d); falhas=0
q(){ psql -X -q -At -v ON_ERROR_STOP=1 -d $DB "$@"; }
u(){ printf '00000000-0000-0000-0000-%012d' "$1"; }
A=aaaaaaaa-0000-0000-0000-000000000000
psql -X -q -d postgres -c "drop database if exists $DB" -c "create database $DB" 2>/dev/null
q -f stub_supabase.sql && q -1 -f "$MIG" || exit 2
q -c "insert into auth.users(id) select ('00000000-0000-0000-0000-'||lpad(g::text,12,'0'))::uuid from generate_series(1,9) g"

sessao(){ # nivel usuario papel espera saida
  psql -X -q -At -d $DB -v ON_ERROR_STOP=1 -v VERBOSITY=verbose >"$5" 2>&1 <<S
begin isolation level $1;
select count(*) from public.membros;
select pg_sleep($4);
insert into public.membros(user_id,empresa_id,papel) values ('$(u $2)','$A','$3');
select pg_sleep(1.5);
commit;
\echo CONFIRMADA
S
}
for nivel in "read committed" "repeatable read" "serializable"; do
  for caso in principal:1 usuario:3 limitado:2; do
    papel=${caso%:*}; max=${caso#*:}
    q -c "delete from public.membros; delete from public.empresas; insert into public.empresas(id,nome) values ('$A','A')"
    for i in $(seq 1 $((max-1))); do q -c "insert into public.membros(user_id,empresa_id,papel) values ('$(u $i)','$A','$papel')"; done
    sessao "$nivel" 7 $papel 0.3 $T/s1 & sessao "$nivel" 8 $papel 0.8 $T/s2 & wait
    ok=$(cat $T/s1 $T/s2 | grep -c CONFIRMADA)
    erro=$(cat $T/s1 $T/s2 | grep -o 'ERROR:  [0-9A-Z]\{5\}' | awk '{print $2}' | tr '\n' ' ')
    total=$(q -c "select count(*) from public.membros where papel='$papel' and ativo")
    esperado=40001; [ "$nivel" = "read committed" ] && esperado=P0001
    r=OK; { [ $ok = 1 ] && [ $total = $max ] && [ "$erro" = "$esperado " ]; } || { r=FALHOU; falhas=$((falhas+1)); }
    printf '%-6s %-15s %-9s confirmadas=%s ativos=%s/%s erro=%s\n' $r "$nivel" $papel $ok $total $max "$erro"
  done
done
psql -X -q -d postgres -c "drop database $DB"; rm -rf $T
echo "falhas: $falhas"; [ $falhas = 0 ]
