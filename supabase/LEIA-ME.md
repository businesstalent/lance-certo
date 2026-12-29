# Etapa 1 (revisão 4): empresas, perfis e permissões
Migração 001 aplicada em 29/12/2026 no projeto lance certo sp (zuytfirsqovziivsqjsd); testes passaram (ROLLBACK).

## Ordem
1. Aplicar migrations/20261229231650_001_base.sql (já aplicada neste projeto; não repetir).
2. Rodar testes/001_testes.sql no SQL Editor (termina em ROLLBACK).
3. Criar a conta do administrador e rodar administracao/criar_primeiro_admin.sql com o UUID.
4. No painel: desativar o cadastro público e ativar MFA (TOTP). Ativar MFA também na sua conta Supabase e GitHub.

## Regras
- Um usuário, uma empresa. Até 1 principal, 3 usuários e 2 limitados ativos.
- Administrador da plataforma só atua com sessão MFA (aal2); o app ainda não tem tela de MFA.
- Só o administrador cria empresas e inclui pessoas. Empresas são suspensas, não excluídas pelo app.
- Só o administrador define ou remove o bloqueio (o servidor e o painel também, pois ignoram a RLS). Bloqueado fica inativo.
- pode_ver_lancamento vale só para leitura.

## Limitações
- A chave secreta (service_role) ignora a RLS: nunca no frontend nem no GitHub.
- Não há histórico de alterações de perfis (recomendado para uma próxima etapa).
- reversao/001_reversao.sql APAGA empresas, membros e administradores.

## Teste de concorrência
Somente em PostgreSQL local descartável: `PGHOST=... PGUSER=postgres bash testes/local/concorrencia.sh`
