# Histórico
## Revisão 4
- Somente testes e documentação; migração, reversão e script do administrador iguais aos da revisão 3.
- O bloco da revisão 3 passa a criar os próprios dados; troca de perfil testada sem vaga e com vaga.
- Limites conferidos ao longo do teste; recusas por limite exigem a mensagem, não só P0001.
- O erro apontado na linha 103 da revisão 3 não se reproduziu (havia 2 usuários ativos, 1 vaga).
## Revisão 3
- Gatilho `proteger_membro`: segunda barreira para `bloqueado_admin` (substitui `impedir_transferencia`).
- Restrição `bloqueado_fica_inativo`: bloquear exige `ativo=false`, para não ocupar vaga.
- Comentário sobre o bloqueio de concorrência (FOR UPDATE causa deadlock e falha em REPEATABLE READ).
- Testes: casos do principal e do bloqueio; novo `testes/local/concorrencia.sh` e simulação do Supabase.
- Reversão ajustada ao novo nome da função.
## Revisão 2
- Limite de perfis resistente a concorrência; `bloqueado_admin`; limite verificado após a RLS; MFA para administrador;
  reversão sem CASCADE; testes com código de erro.
## Revisão 1
- Versão inicial (não aplicar).
