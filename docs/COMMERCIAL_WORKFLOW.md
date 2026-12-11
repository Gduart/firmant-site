# Fluxo comercial e aprovação FIRMANT

## Escopo implementado

- Briefing por link exclusivo, salvamento em rascunho e envio final.
- Briefing enxuto para Brasil e exterior: contato exige somente nome, e-mail e WhatsApp (com código internacional). Empresa/marca, Instagram e site são opcionais; documento e endereço não são solicitados nem exigidos para enviar o briefing. Informações antigas permanecem preservadas. Nome do projeto, descrição e consentimento continuam obrigatórios no envio; salvar rascunho aceita preenchimento parcial. Esta mudança não habilita meios de pagamento internacionais nem altera os requisitos posteriores de contratação/cobrança.
- Até 10 anexos JPG/PNG de 10 MB, privados no R2, com exclusão manual.
- Proposta comercial criada a partir do briefing, itens, etapas de pagamento, termos, versões imutáveis, PDF e envio por Gmail SMTP.
- Aceite/recusa com versão, hash, nome, e-mail, data, IP e navegador.
- Primeira etapa cobrada pelo fluxo já existente de pedidos e Asaas; o webhook sincroniza a etapa e o projeto sem interromper pedidos antigos.
- Pagamento de propostas fixado em duas etapas: entrada de 50% após o aceite e saldo de 50% após a aprovação, antes da entrega final. O projeto permanece bloqueado para produção até a confirmação da entrada.
- Checkouts expirados são identificados no Admin e no link público. A regeneração cria uma nova cobrança, troca o link atual e preserva a cobrança substituída em um histórico somente para consulta.
- A proposta oferece Pix e cartão de 1x a 12x, com cálculo das taxas e simulação Asaas no backend. Cartão usa cobrança direta: `value` em 1x e `installmentCount` + `installmentValue` em 2x–12x. Uma cobrança ativa pode ser cancelada e substituída pelo Admin.
- O Admin abre detalhes de proposta dentro da rota estática `/admin/propostas`, repetindo o hotfix já usado para briefings e evitando depender de uma nova navegação SSR dinâmica no Cloudflare.
- O link público `/proposta/:token` redireciona para a página estática `/proposta.html?token=...`; os dados são buscados pela API depois do carregamento, reduzindo a execução do Worker principal ao abrir links. A interface React `/proposta?token=...` também permanece disponível.
- Portal privado para aprovar imagem, carrossel e vídeo MP4, com comentários gerais, por slide ou timecode.
- Aprovação e rodadas de revisão registradas por versão.

As mídias ainda em revisão não são expostas pelo token da proposta. Depois do aceite e da confirmação da entrada fixa de 50%, a equipe envia as prévias e gera um token separado no portal de revisão. A separação evita que um link comercial conceda acesso antecipado a arquivos de produção.

Depois da aprovação formal, a versão aprovada também fica visível na proposta aceita. O arquivo continua privado no R2 e a transmissão exige que o token da proposta permaneça ativo e válido; comentários e decisões continuam restritos ao portal de revisão.

### Worker público leve

O HTML público da proposta é servido diretamente pelo Static Assets em `/proposta.html`. As rotas antigas `/proposta/:token`, a leitura pública no D1 e o streaming privado no R2 passam pelo Worker mínimo `firmant-proposal-edge`, evitando carregar Next/React/OpenNext nessas requisições. As ações de aceite, pagamento e PDF são encaminhadas ao Worker principal.

O upload de prévias também usa esse Worker leve. O Admin cria uma sessão opaca válida por 20 minutos, envia cada arquivo em um `PUT` bruto diretamente ao R2 e só então pede ao Worker principal para registrar a versão. O MP4 não passa por `formData()` nem `arrayBuffer()` no Next/OpenNext. Tamanho, MIME, assinatura binária e presença no R2 são verificados antes da finalização no D1.

Comandos operacionais:

```powershell
npm run deploy:proposal-edge:staging
npm run deploy:proposal-edge:preview
npm run deploy:proposal-edge
```

## Recursos Cloudflare necessários

### Revisão após contratação do Workers Paid

- A contratação e o alerta de orçamento foram informados pelo responsável pela conta; esta revisão local não consultou configurações ou métricas remotas.
- Os arquivos Wrangler não fixam `limits.cpu_ms`. O padrão documentado do Paid é 30 segundos de CPU por requisição HTTP; não foi adicionado limite arbitrário nem aumentado para cinco minutos sem medição que justifique isso.
- Preservar Static Assets, Worker público leve e upload por streaming ao R2: a memória continua limitada a 128 MB por isolate mesmo no plano pago.
- Observabilidade já está habilitada nos Workers. Para avaliar recorrência de 1102, distinguir `exceededCpu` de `exceededMemory` nos logs/métricas; HTTP 200 isoladamente não homologa o fluxo completo.
- O cliente Asaas lê o corpo de erro uma única vez. Respostas HTML, texto, vazias ou JSON inválido preservam o status e produzem mensagem controlada, sem repetir automaticamente operações financeiras.
- Teste local sem rede ou cobrança: `node --test scripts/asaas-client.test.cjs`.
- Referência: https://developers.cloudflare.com/workers/platform/limits/

Antes do deploy, criar os buckets privados (caso ainda não existam):

```powershell
npx wrangler r2 bucket create firmant-private-assets
npx wrangler r2 bucket create firmant-private-assets-staging
```

Aplicar a expiração automática de sete dias somente ao prefixo de anexos de briefing:

```powershell
npm run r2:lifecycle
npm run r2:lifecycle:staging
```

As prévias em `reviews/` não usam essa regra de sete dias; sua disponibilidade é controlada pelos links temporários e pelo Admin.

## Banco de dados

Aplicar todas as migrations pendentes na ordem numérica, primeiro em staging e
somente depois em produção. Elas são aditivas e não alteram as tabelas
existentes de pedidos, pagamentos, contratos ou blog.

A `0007` acrescenta ao briefing os dados exigidos pelo checkout hospedado do
Asaas: número, complemento, bairro e CEP. Para briefings antigos ou propostas
sem briefing completo, o checkout não envia um cadastro parcial; o próprio
Asaas solicita os dados ao cliente, evitando rejeição da sessão.

A `0010` cria o histórico de cobranças substituídas das propostas. Ela deve ser
aplicada antes do deploy do código que exibe e regenera checkouts expirados.

## Variáveis e segredos

- `FIRMANT_ADMIN_SESSION_SECRET`: segredo independente para assinar a sessão do Admin. Há fallback temporário para a senha atual, mas produção deve ter um valor próprio.
- `BRIEFING_LINK_TTL_DAYS`: padrão 14.
- `REVIEW_LINK_TTL_DAYS`: padrão 14.
- `PRIVATE_ASSETS`: binding R2 definido nos dois arquivos Wrangler.
- As configurações Asaas e Gmail existentes continuam sendo reutilizadas.

## Limites operacionais do MVP

- Vídeos: MP4 pronto para navegador, até 95 MB por versão. Não há transcodificação/HLS automática nesta fase.
- Recomenda-se enviar vídeo de prévia já comprimido e com marca d'água. O portal adiciona também uma identificação visual, mas nenhum mecanismo web impede download por um usuário determinado.
- Os textos-base da proposta foram estruturados a partir do documento fornecido. Revisão jurídica profissional continua recomendada antes do uso em escala.

## Checklist de ativação

1. Criar buckets R2.
2. Aplicar a migration em staging.
3. Configurar segredos e variáveis.
4. Aplicar a regra de lifecycle de sete dias.
5. Fazer deploy em staging.
6. Testar briefing, publicação, PDF/e-mail, aceite, checkout Asaas sandbox, webhook, projeto, imagem, carrossel e vídeo.
7. Repetir migration/configuração/deploy em produção após aprovação.

## Validação de staging em 2026-08-30

- Briefing: rascunho, upload JPG privado, leitura, exclusão manual e envio final.
- Proposta: leitura pública, aceite, criação de projeto e checkout Pix no Asaas Sandbox.
- Idempotência: nova solicitação de pagamento reutilizou o mesmo pedido e checkout.
- Portal de conteúdo: streaming privado de imagem, feedback de revisão e aprovação formal.
- Limpeza: registros D1 e objetos R2 usados nos testes foram removidos.

## Validação do upload por streaming em 2026-09-02

- Migration `0009_review_upload_sessions.sql` aplicada em staging.
- Worker leve publicado em staging e testado com envio bruto de MP4 ao R2.
- Resposta HTTP 200, tamanho armazenado confirmado e registro D1 verificado.
- Arquivo, sessão, projeto e proposta descartáveis removidos ao final do teste.
