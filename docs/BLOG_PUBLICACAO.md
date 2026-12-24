# Publicação de artigos no Blog

## Acesso

`/admin/blog`, com o token `BLOG_ADMIN_TOKEN` (segredo do ambiente; não registrar aqui).

## Passo a passo

1. Preencha título, resumo e categoria. O slug é gerado pelo título.
2. Envie a capa (veja abaixo) e preencha a descrição da imagem.
3. Cole o texto em Markdown no campo **Conteúdo**. O campo mostra o código (`##`, `**`); isso é esperado.
4. Clique em **Visualizar** para conferir a formatação. **Escrever** volta para a edição.
5. Salve como **Rascunho** ou **Publicado**.

Copie o texto **em Markdown** (na maioria dos assistentes, o botão "copiar" já faz isso).
Selecionar o texto formatado na tela e colar perde títulos, negritos e listas.

## Markdown aceito

| Escreva | Resultado |
|---|---|
| `## Seção` | título de seção (`#` também vira seção) |
| `### Subtítulo` | subtítulo |
| `**negrito**`, `*itálico*` | destaque |
| `[texto](https://endereco)` | link (`https`, `mailto`, `/pagina` ou `#ancora`) |
| `- item` ou `1. item` | listas |
| `> frase` | citação |
| `---` | separador |
| `\| A \| B \|` seguido de `\|---\|---\|` | tabela |

Não são aceitos: imagens no meio do texto, HTML, listas dentro de listas e blocos de código.

## Imagem de capa

- Ideal: **1600 × 900 px** (16:9), JPG, PNG ou WebP de até 15 MB.
- O painel recorta pelo centro e converte para WebP de até 500 KB.
- A prévia e a capa do artigo ainda cortam bordas conforme a tela. Mantenha texto e ícones
  na área central de 1150 × 750 px.
