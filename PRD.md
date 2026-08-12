# PRD — DashPJG
**Plataforma de Rastreamento de Campanhas e Conversões (uso interno/limitado)**

*Revisão 2 — 2026-08-11*

---

## 1. Visão Geral

DashPJG é uma plataforma multi-tenant de rastreamento de campanhas de marketing digital e conversões, no modelo Utmify/Voluum. Cada usuário se cadastra, conecta suas próprias credenciais de anúncio (pixel, token, conta de anúncios) e cadastra um ou mais produtos/funis para rastrear. A plataforma captura cliques (pagos e orgânicos), associa vendas aos anúncios ou origens de tráfego, envia eventos de conversão de volta às plataformas de anúncio via API server-side, e apresenta um dashboard consolidado com as métricas do negócio.

> **Nota de escopo:** esta plataforma é de uso limitado/interno e não será lançada comercialmente. Diferenciação competitiva e modelo de monetização não são requisitos do projeto.

## 2. Problema e Objetivo

Anunciantes perdem precisão de atribuição por depender só de pixels client-side (bloqueadores de anúncio, iOS, cookies de terceiros). O objetivo do DashPJG é oferecer uma plataforma própria, multi-produto, que:

- Rastreie a origem real de cada venda (campanha, conjunto, anúncio, UTM, ou origem orgânica — blog, bio do Instagram, etc.).
- Envie conversões de volta para as plataformas de anúncio via API server-side (Conversions API), seguindo as boas práticas do Meta para maximizar qualidade de sinal (Event Match Quality) **e minimizar risco de restrição/bloqueio de conta de anúncio ou Business Manager**.
- Consolide gasto (via API das plataformas de anúncio) e receita (via webhooks de checkout) num único dashboard por conta.
- Permita análise de LTV/recorrência de clientes ao longo do tempo, não só a primeira compra.

## 3. Usuários e Personas

- **Usuário da plataforma (tenant):** afiliado, infoprodutor ou agência que anuncia um ou mais produtos e quer rastrear performance e ROAS.
- Cada usuário só enxerga seus próprios dados. Não há hierarquia de "clientes dentro de clientes" na V1 (sem sub-contas de agência ainda).

## 4. Escopo

### Dentro do MVP
- Cadastro/login de usuários (multi-tenant).
- Cadastro de integrações de anúncio (Meta Ads: pixel ID + access token de **System User** da Business Manager + ad account ID).
- Cadastro de produtos, cada um com script de rastreamento próprio e webhook de conversão próprio.
- Script de rastreamento client-side (captura UTM — pago e orgânico —, fbclid/ttclid/gclid, fbp/fbc, gera click_id). IP e user agent são capturados **no servidor**, não no cliente.
- Recebimento de webhooks de venda de pelo menos uma plataforma de checkout (adaptador inicial configurável).
- Motor de atribuição (casar clique → venda), com janela de atribuição configurável e fallback de casamento.
- Envio de eventos de conversão via Meta Conversions API, deduplicado com o pixel do navegador, com campos de match hasheados (EMQ).
- Sincronização periódica de gasto/impressões/cliques via Meta Marketing API, incluindo monitoramento de status/saúde da conta de anúncio.
- Identificação estável de cliente entre pedidos, para permitir análise de LTV.
- Dashboard com: receita, gasto, ROAS, CPA, taxa de conversão, ranking de campanhas/anúncios, LTV/recorrência por cliente, visão consolidada de todos os produtos do usuário.

### Fora do MVP (fases futuras)
- Integrações com Google Ads e TikTok Ads.
- Múltiplos adaptadores de checkout prontos (Hotmart, Kiwify, GREENN, etc.) além do inicial.
- Contas de agência com sub-clientes.
- Relatórios exportáveis e alertas automáticos.
- App mobile.

## 5. Requisitos Funcionais

### 5.1 Autenticação e Multi-tenancy
- Login/cadastro de usuários (e-mail/senha, com possibilidade de OAuth depois).
- Isolamento total de dados por conta (Row Level Security no banco).

### 5.2 Gestão de Integrações de Anúncio
- Usuário cadastra: plataforma, pixel ID, access token, ad account ID.
- **Token deve ser gerado a partir de um System User da Business Manager** (não token de usuário pessoal) — reduz risco de invalidação por restrição de conta pessoal e é a prática recomendada pela Meta para integrações server-side. Permissões mínimas necessárias: `ads_management`, `ads_read`, `business_management`.
- Tokens armazenados de forma criptografada (Supabase Vault), nunca expostos no frontend.
- Validação da credencial no momento do cadastro (teste de chamada à API).
- Monitoramento contínuo do status da conta de anúncio/token (não só expiração — também sinais de restrição/revisão), com alerta ao usuário.

### 5.3 Gestão de Produtos
- Usuário cria um produto e recebe:
  - Um `public_tracking_key` para o script de rastreamento.
  - Uma URL de webhook única e um `webhook_secret` para configurar na plataforma de checkout (usado para assinatura HMAC, ver 5.5).
- Um produto pode ser vinculado a uma ou mais integrações de anúncio.
- **Anúncios devem usar os parâmetros dinâmicos do Meta na URL de destino** (`utm_campaign={{campaign.id}}`, `utm_content={{ad.id}}`, `utm_medium={{adset.id}}` ou equivalente) para que o clique capturado já traga o `campaign_id`/`adset_id`/`ad_id` reais — isso é o que permite cruzar `campaign_spend` (por campanha) com receita por produto quando uma mesma conta de anúncio roda campanhas de mais de um produto. Documentar isso como parte do processo de configuração de cada produto, não é automático.

### 5.4 Script de Rastreamento (client-side)
- Snippet JS leve, embutível na página do produto.
- Captura: UTMs (inclusive de origens orgânicas — blog, bio do Instagram, etc., mesmo sem `fbclid`), fbclid/ttclid/gclid, fbp/fbc.
- IP e user agent são capturados **no endpoint de ingestão no servidor** (a partir da requisição HTTP), não pelo JS no navegador.
- Gera e persiste um `click_id` próprio (localStorage + envio ao backend).
- Propaga o `click_id` até o checkout (via querystring), com fallback de reconciliação por `fbclid`/`fbp`+`fbc` caso o `click_id` se perca no caminho (ex: redirecionamento do checkout que corta parâmetros).

### 5.5 Recebimento de Conversões (server-side)
- Endpoint de webhook por produto.
- Adaptador de normalização por plataforma de checkout (payload bruto → schema interno: `order_id`, `value`, `status`, `click_id`, dados de cliente para EMQ/LTV — ver 5.6).
- Validação de autenticidade via assinatura **HMAC-SHA256** do payload usando `webhook_secret` (não como secret estático em querystring).

### 5.6 Motor de Atribuição
- Processo assíncrono que associa cada `order` recebida ao `tracking_click` correspondente pelo `click_id`, dentro de uma **janela de atribuição configurável** (padrão: 7 dias clique / 1 dia view, alinhado ao padrão do Meta, para que o ROAS reportado seja comparável ao do Gerenciador de Anúncios).
- Se o `click_id` não bater, tentar reconciliação secundária por `fbclid` ou combinação `fbp`+`fbc` dentro da mesma janela, antes de marcar como não atribuída.
- Vendas sem correspondência ficam marcadas como "não atribuídas" (visível no dashboard, não descartadas).
- Cada `order` é associada a um identificador estável de cliente (`customer_id`, ver seção 6) para permitir análise de LTV entre pedidos.

### 5.7 Envio de Conversões às Plataformas de Anúncio
- Fila assíncrona com retry e idempotência (reenvio de um job não deve gerar contagem duplicada — `event_id` estável garante dedup do lado do Meta mesmo em reprocessamento).
- Envio via Conversions API usando o token do próprio usuário (System User).
- Deduplicação com o evento de pixel do navegador (mesmo `event_id`, mesma ação/janela de tempo).
- Payload inclui campos de match hasheados (SHA-256) para maximizar Event Match Quality: e-mail, telefone, `external_id`, `fbc`/`fbp`, IP do cliente, user agent.
- Uso de `test_event_code` durante desenvolvimento/homologação, desativado em produção.

### 5.8 Sincronização de Gasto de Campanhas
- Job periódico (cron) por integração de anúncio ativa.
- Busca spend, impressões e cliques por campanha/conjunto/anúncio.
- Respeita rate limit dinâmico da Marketing API com backoff exponencial em erros de limite/autenticação (evita padrão de chamadas que possa ser sinalizado como uso automatizado abusivo).
- Renovação/alerta de token expirado ou revogado.
- Monitoramento do campo de status/saúde da conta de anúncio como sinal antecedente de possível restrição.

### 5.9 Dashboard
- Filtros por produto, período, campanha.
- Métricas: receita, gasto, ROAS, CPA, ticket médio, taxa de conversão do funil.
- Ranking de campanhas/anúncios por performance.
- LTV e recorrência de compra por cliente (usando `customer_id` estável entre pedidos).
- Visão consolidada somando todos os produtos da conta.

## 6. Modelo de Dados (alto nível)

```
accounts
 └── ad_integrations (platform, ad_account_id, pixel_id, access_token [Vault], token_status)
 └── customers (customer_id, email_hash, phone_hash, external_id)
 └── products (public_tracking_key, webhook_secret)
       └── product_ad_links (product_id, ad_integration_id, campaign_id?) -- vincula produto a campanhas quando 1 conta serve múltiplos produtos
       └── tracking_clicks (click_id, utm_*, campaign_id, adset_id, ad_id, fbclid, fbp, fbc, ip, user_agent, created_at)
       └── orders (order_id, click_id, customer_id, value, status, checkout_platform, attribution_method)
 └── campaign_spend (ad_account_id, campaign_id, adset_id, ad_id, spend, impressions, clicks, date)
 └── ad_account_status_log (ad_integration_id, status, checked_at) -- monitoramento de saúde/restrição
```

Todas as tabelas com `account_id` (direto ou via join) e Row Level Security ativa.

## 7. Arquitetura Técnica

- **Backend/DB:** Postgres com Row Level Security (Supabase) — Auth nativo, Edge Functions para endpoints de ingestão e webhooks, **Vault** para armazenamento de tokens/segredos.
- **Fila assíncrona:** processamento de envio de conversões e atribuição via tabela de jobs + processamento periódico, com controle de idempotência por `event_id`/job status (evita travar o recebimento de webhooks).
- **Frontend:** aplicação web React para dashboard e área de configuração de integrações/produtos.
- **Script de rastreamento:** arquivo JS estático servido via CDN, versionado por produto. IP/user agent capturados no endpoint de ingestão, não no script.

## 8. Requisitos Não-Funcionais

- **Segurança:** tokens de terceiros sempre em Supabase Vault, nunca expostos ao frontend; isolamento rígido entre contas (RLS); validação de assinatura HMAC em todos os webhooks.
- **Escalabilidade:** ingestão de cliques e recebimento de webhooks não podem ser bloqueantes; picos de campanha não podem causar perda de dados.
- **Confiabilidade:** retry automático e idempotente em falhas de envio à Conversions API; vendas nunca são descartadas mesmo sem atribuição.
- **Conformidade com boas práticas do Meta:** uso de System User tokens, respeito a rate limits com backoff, EMQ completo, dedup real pixel×CAPI, `test_event_code` em homologação — tratados como requisito de primeira classe para reduzir risco de restrição/bloqueio de conta de anúncio ou Business Manager.
- **Observabilidade:** logs de cada webhook recebido, cada evento enviado às plataformas de anúncio, status de cada integração e histórico de saúde da conta de anúncio.

## 9. Stack Tecnológica

- Banco de dados + Auth + Functions + Vault: Supabase (Postgres, RLS, Edge Functions).
- Frontend: React (dashboard multi-tenant).
- Fila: tabela de jobs no Postgres processada periodicamente (sem dependência de serviço externo na V1).

## 10. Fases / Roadmap

1. **Fase 1 — Fundação:** autenticação multi-tenant, modelo de dados, RLS, cadastro de produtos e integrações (incl. Vault para tokens).
2. **Fase 2 — Captura:** script de rastreamento, endpoint de ingestão de cliques (captura de IP/UA no servidor, UTM orgânica).
3. **Fase 3 — Conversão:** webhook de venda (1 adaptador de checkout, assinatura HMAC), motor de atribuição com janela e fallback.
4. **Fase 4 — Retorno às plataformas:** envio via Conversions API com EMQ completo, dedup e idempotência.
5. **Fase 5 — Métricas de mídia:** sync de gasto via API de anúncios, monitoramento de saúde de conta.
6. **Fase 6 — Dashboard:** consolidação, ranking, LTV e visualização de todas as métricas.

## 11. Critérios de Aceite / Métricas de Sucesso

- Um usuário consegue se cadastrar, conectar uma conta de anúncio (via System User token) e um produto, e ver o primeiro clique rastreado em menos de 5 minutos.
- Uma venda real gerada via checkout é corretamente atribuída à campanha de origem em até alguns segundos após o webhook.
- O evento de conversão aparece deduplicado no Gerenciador de Anúncios da plataforma correspondente, com Event Match Quality em nível "bom" ou superior.
- O dashboard reflete gasto e receita do dia com defasagem máxima aceitável definida (ex: até 1h para spend, tempo real para receita).
- Nenhuma ação do sistema (padrão de chamadas à API, tokens usados) provoca sinalização de uso automatizado abusivo pela Meta.
