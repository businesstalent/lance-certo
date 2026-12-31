-- APAGA o catalogo, as respostas das fontes e o historico de consultas.
-- O bucket 'produtos' e as imagens devem ser removidos pelo painel (Storage).
drop table public.consultas;
drop table public.produto_fontes;
drop table public.produtos;
