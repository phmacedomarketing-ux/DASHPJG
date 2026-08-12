import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

/*
 * Webhook de venda — adaptador genérico + nativo GREENN (PRD 5.5).
 *
 * POST /functions/v1/receive-order/{webhook_secret}
 *
 * Autenticação: o segredo vai na própria URL, não em header assinado.
 * PRD 5.5 original pedia HMAC-SHA256 assumindo que a plataforma de
 * checkout assina o payload — mas a GREENN (avaliada em 2026-08-12) não
 * documenta nenhum mecanismo de assinatura/HMAC pros webhooks dela, então
 * essa exigência é inviável tal como escrita. A URL em si (com
 * webhook_secret de 256 bits, gerado por gen_random_bytes(32) — ver
 * products.webhook_secret) passa a ser o próprio segredo, no mesmo
 * padrão que a maioria das plataformas de checkout brasileiras usa
 * quando não oferecem assinatura. Risco residual: quem tiver a URL
 * consegue forjar pedidos; por isso ela nunca deve aparecer em logs
 * (nem de acesso do Supabase, nem de terceiros) e deve ser tratada como
 * credencial — rotacionável recriando o produto se vazar.
 *
 * Aceita dois formatos de corpo, detectados automaticamente:
 *
 * 1) Nativo GREENN — o payload cru que ela manda (evento "saleUpdated"),
 *    reconhecido pela presença de `sale`. Normalizado internamente pra
 *    normalizeGreennPayload(). sale.status confirmado literalmente em
 *    payloads reais (2026-08-12) pra todos os eventos de venda: "paid",
 *    "refused" (estado terminal próprio, não cai em "pending"),
 *    "refunded", "chargedback" (grafia própria da GREENN — não é
 *    "chargeback"), "unpaid" e "waiting_payment" (mapeiam pra "pending",
 *    que é o que significam de fato). Também confirmado: sale.amount,
 *    sale.method (CREDIT_CARD/PIX/BOLETO/...), client.email/cellphone/id,
 *    saleMetas[] com utm_source/utm_medium/utm_campaign. Ainda não
 *    confirmado num teste real: se click_id/fbclid chegam em saleMetas
 *    quando o link de tráfego pago os inclui na querystring, e como
 *    order bump aparece (sale.bump_id existe mas só veio null até agora).
 *    Eventos de lead (type:"lead", ex: "checkoutAbandoned") têm shape
 *    próprio, sem `sale` — não são processados, só respondem 200 vazio
 *    (ver checagem logo no início do handler).
 *
 * 2) Genérico — formato próprio, pra automações tipo Zapier/n8n que
 *    traduzam outras plataformas pra este shape, ou testes manuais:
 * {
 *   "order_id": "string",               // obrigatório, id da venda na plataforma de checkout
 *   "value": number,                     // obrigatório
 *   "currency": "BRL",                   // opcional, default BRL
 *   "status": "pending"|"paid"|"refunded"|"chargeback"|"canceled", // obrigatório
 *   "checkout_platform": "string",       // opcional, default "generic"
 *   "payment_method": "string|null",     // opcional
 *   "click_id": "string|null",           // propagado pelo dashpjg.js até o checkout
 *   "fbclid": "string|null",             // fallback de atribuição (PRD 5.6)
 *   "fbp": "string|null",
 *   "fbc": "string|null",
 *   "customer": { "email": "string|null", "phone": "string|null", "external_id": "string|null" }
 * }
 *
 * Reenvios do mesmo order_id atualizam status/valor (ex: pending -> paid)
 * sem re-disparar a atribuição, que só roda na primeira vez que o pedido é visto.
 */

const VALID_STATUS = ["pending", "paid", "refunded", "chargeback", "canceled", "refused"];

interface OrderPayload {
  order_id?: string;
  value?: number;
  currency?: string;
  status?: string;
  checkout_platform?: string;
  payment_method?: string | null;
  click_id?: string | null;
  fbclid?: string | null;
  fbp?: string | null;
  fbc?: string | null;
  customer?: { email?: string | null; phone?: string | null; external_id?: string | null };
}

interface GreennPayload {
  sale?: { id?: number | string; status?: string; amount?: number; method?: string | null };
  client?: { id?: number | string; email?: string | null; cellphone?: string | null };
  currency?: string;
  saleMetas?: { meta_key?: string; meta_value?: string }[];
}

function isGreennPayload(raw: unknown): raw is GreennPayload {
  return typeof raw === "object" && raw !== null && "sale" in raw && typeof (raw as GreennPayload).sale === "object";
}

// Confirmados literalmente em payloads reais (2026-08-12): "paid",
// "refused", "refunded", "chargedback" (grafia própria da GREENN, com
// "d" — não é "chargeback"), "unpaid" e "waiting_payment" (esses dois
// últimos mapeiam pra "pending" mesmo, é exatamente o que significam:
// boleto gerado, aguardando o cliente pagar). Nunca falha: status
// desconhecido cai em "pending" — a venda nunca é descartada (PRD 5.6).
function mapGreennStatus(raw: string | undefined): string {
  const s = (raw ?? "").toLowerCase();
  if (s === "paid") return "paid";
  if (s === "refused" || s.includes("declin")) return "refused";
  if (s.includes("refund") || s.includes("reembols")) return "refunded";
  if (s.includes("chargedback") || s.includes("chargeback")) return "chargeback";
  if (s.includes("cancel")) return "canceled";
  return "pending";
}

function normalizeGreennPayload(raw: GreennPayload): OrderPayload {
  const metas: Record<string, string> = {};
  for (const m of raw.saleMetas ?? []) {
    if (m?.meta_key) metas[m.meta_key] = m.meta_value ?? "";
  }

  return {
    order_id: raw.sale?.id != null ? String(raw.sale.id) : undefined,
    value: typeof raw.sale?.amount === "number" ? raw.sale.amount : undefined,
    currency: raw.currency ?? "BRL",
    status: mapGreennStatus(raw.sale?.status),
    checkout_platform: "greenn",
    payment_method: raw.sale?.method || null,
    click_id: metas.click_id || null,
    fbclid: metas.fbclid || null,
    fbp: metas.fbp || null,
    fbc: metas.fbc || null,
    customer: raw.client
      ? {
          email: raw.client.email || null,
          phone: raw.client.cellphone || null,
          external_id: raw.client.id != null ? String(raw.client.id) : null,
        }
      : undefined,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  const webhookSecret = new URL(req.url).pathname.split("/").filter(Boolean).pop();
  if (!webhookSecret) {
    return json({ error: "webhook_secret ausente na URL" }, 400);
  }

  const rawBody = await req.text();

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(supabaseUrl, serviceRoleKey);

  // A busca por webhook_secret já É a autenticação (ver comentário no
  // topo do arquivo) — não existe um segundo fator de verificação aqui.
  const { data: product, error: productError } = await admin
    .from("products")
    .select("id, account_id")
    .eq("webhook_secret", webhookSecret)
    .single();

  if (productError || !product) {
    return json({ error: "Produto não encontrado" }, 404);
  }

  let raw: unknown;
  try {
    raw = JSON.parse(rawBody);
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  // Eventos de lead (ex: "checkoutAbandoned") não são vendas — a GREENN
  // manda um shape totalmente diferente (`lead` em vez de `sale`). Fora
  // de escopo por ora (não é PRD do MVP), mas devolver 200 em vez de 400
  // evita erro falso nos logs/retentativas se esse evento estiver
  // marcado no cadastro do webhook.
  if (typeof raw === "object" && raw !== null && (raw as { type?: string }).type === "lead") {
    return json({ ok: true, ignored: "lead events not processed yet" }, 200);
  }

  const body: OrderPayload = isGreennPayload(raw) ? normalizeGreennPayload(raw) : (raw as OrderPayload);

  const { order_id, value, status } = body;
  if (!order_id || typeof value !== "number" || !status) {
    return json({ error: "order_id, value e status são obrigatórios" }, 400);
  }
  if (!VALID_STATUS.includes(status)) {
    return json({ error: `status inválido, use um de: ${VALID_STATUS.join(", ")}` }, 422);
  }

  const { data: existing } = await admin
    .from("orders")
    .select("id")
    .eq("product_id", product.id)
    .eq("order_id", order_id)
    .maybeSingle();

  if (existing) {
    // Atualização de um pedido já visto (ex: pending -> paid). Não mexe em
    // atribuição/cliente, que já foram resolvidos na primeira chamada.
    const { error: updateError } = await admin
      .from("orders")
      .update({
        value,
        status,
        payment_method: body.payment_method ?? null,
        fbclid: body.fbclid ?? null,
        fbp: body.fbp ?? null,
        fbc: body.fbc ?? null,
        raw_payload: raw,
      })
      .eq("id", existing.id);

    if (updateError) return json({ error: "Falha ao atualizar pedido", detail: updateError.message }, 500);
    if (status === "paid") await enqueueCapiSend(admin, existing.id);
    return json({ ok: true, order_id, updated: true }, 200);
  }

  const customerId = await resolveCustomer(admin, product.account_id, body.customer);

  const { data: order, error: insertError } = await admin
    .from("orders")
    .insert({
      account_id: product.account_id,
      product_id: product.id,
      order_id,
      value,
      currency: body.currency ?? "BRL",
      status,
      checkout_platform: body.checkout_platform ?? "generic",
      payment_method: body.payment_method ?? null,
      click_id: body.click_id ?? null,
      fbclid: body.fbclid ?? null,
      fbp: body.fbp ?? null,
      fbc: body.fbc ?? null,
      customer_id: customerId,
      raw_payload: raw,
    })
    .select("id")
    .single();

  if (insertError || !order) {
    return json({ error: "Falha ao salvar pedido", detail: insertError?.message }, 500);
  }

  // Enfileira a atribuição em vez de rodar inline — mantém o webhook rápido
  // e não bloqueia o recebimento em pico de campanha (PRD 8, escalabilidade).
  const { error: jobError } = await admin.from("jobs").insert({
    type: "attribution",
    payload: { order_id: order.id },
    idempotency_key: `attribution:${order.id}`,
  });
  if (jobError && !jobError.message.includes("duplicate")) {
    console.error("Falha ao enfileirar atribuição", jobError.message);
  }

  if (status === "paid") await enqueueCapiSend(admin, order.id);

  return json({ ok: true, order_id, updated: false }, 201);
});

async function enqueueCapiSend(admin: ReturnType<typeof createClient>, orderId: string): Promise<void> {
  // Atraso de 90s: dá tempo do motor de atribuição (cron de 1 em 1 minuto)
  // já ter rodado, para o envio à CAPI sair com fbc/fbp/IP/UA do clique
  // real quando houver — mas a venda é enviada de qualquer forma, mesmo
  // sem atribuição encontrada (PRD: vendas nunca são descartadas).
  const runAfter = new Date(Date.now() + 90_000).toISOString();
  const { error } = await admin.from("jobs").insert({
    type: "capi_send",
    payload: { order_id: orderId },
    idempotency_key: `capi_send:${orderId}`,
    run_after: runAfter,
  });
  if (error && !error.message.includes("duplicate")) {
    console.error("Falha ao enfileirar envio à Conversions API", error.message);
  }
}

async function resolveCustomer(
  admin: ReturnType<typeof createClient>,
  accountId: string,
  customer?: OrderPayload["customer"],
): Promise<string | null> {
  if (!customer) return null;

  const emailHash = customer.email ? await sha256Hex(customer.email.trim().toLowerCase()) : null;
  const phoneHash = customer.phone ? await sha256Hex(customer.phone.replace(/\D/g, "")) : null;

  if (!emailHash && !phoneHash && !customer.external_id) return null;

  if (emailHash) {
    const { data, error } = await admin
      .from("customers")
      .upsert(
        { account_id: accountId, email_hash: emailHash, phone_hash: phoneHash, external_id: customer.external_id ?? null },
        { onConflict: "account_id,email_hash" },
      )
      .select("id")
      .single();
    if (error) throw error;
    return data.id;
  }

  const { data, error } = await admin
    .from("customers")
    .insert({ account_id: accountId, phone_hash: phoneHash, external_id: customer.external_id ?? null })
    .select("id")
    .single();
  if (error) throw error;
  return data.id;
}

async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
