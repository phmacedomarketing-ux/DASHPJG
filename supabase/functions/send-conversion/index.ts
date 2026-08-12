import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

/*
 * Processa a fila de envio à Meta Conversions API (PRD 5.7).
 * Disparada periodicamente pelo pg_cron (via pg_net), não é pública para
 * uso externo — mas não exige JWT de usuário porque quem chama é o
 * próprio Postgres do projeto, usando a anon key só para passar pelo
 * gateway (o trabalho sensível usa a service role interna da function).
 *
 * event_id = order_id da venda: para o dedup client×server funcionar
 * (PRD 5.7), o Pixel do lado do cliente (na página de obrigado do
 * checkout) precisa disparar o evento Purchase com o MESMO eventID
 * (fbq('track', 'Purchase', {...}, { eventID: order_id })).
 */

const META_GRAPH_VERSION = "v20.0";
const BATCH_SIZE = 20;
const BACKOFF_BASE_MINUTES = 2;

type Admin = ReturnType<typeof createClient>;

Deno.serve(async () => {
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(supabaseUrl, serviceRoleKey);

  const { data: jobs, error: jobsError } = await admin
    .from("jobs")
    .select("*")
    .eq("type", "capi_send")
    .eq("status", "pending")
    .lte("run_after", new Date().toISOString())
    .order("created_at")
    .limit(BATCH_SIZE);

  if (jobsError) {
    return json({ error: jobsError.message }, 500);
  }

  let processed = 0;
  for (const job of jobs ?? []) {
    await admin
      .from("jobs")
      .update({ status: "processing", attempts: job.attempts + 1, updated_at: new Date().toISOString() })
      .eq("id", job.id);

    try {
      await sendOne(admin, job.payload.order_id as string);
      await admin.from("jobs").update({ status: "done", updated_at: new Date().toISOString() }).eq("id", job.id);
    } catch (e) {
      const attempts = job.attempts + 1;
      const failed = attempts >= job.max_attempts;
      const backoffMinutes = Math.min(BACKOFF_BASE_MINUTES ** attempts, 60);
      await admin
        .from("jobs")
        .update({
          status: failed ? "failed" : "pending",
          last_error: e instanceof Error ? e.message : String(e),
          run_after: failed ? job.run_after : new Date(Date.now() + backoffMinutes * 60_000).toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", job.id);
    }
    processed++;
  }

  return json({ processed }, 200);
});

async function sendOne(admin: Admin, orderId: string): Promise<void> {
  const { data: order, error: orderError } = await admin.from("orders").select("*").eq("id", orderId).single();
  if (orderError || !order) throw new Error("Pedido não encontrado");

  const { data: link } = await admin
    .from("product_ad_links")
    .select("ad_integration_id")
    .eq("product_id", order.product_id)
    .limit(1)
    .maybeSingle();
  if (!link) throw new Error("Produto sem integração de anúncio vinculada (product_ad_links)");

  const { data: integration, error: integrationError } = await admin
    .from("ad_integrations")
    .select("*")
    .eq("id", link.ad_integration_id)
    .single();
  if (integrationError || !integration) throw new Error("Integração de anúncio não encontrada");
  if (integration.token_status !== "valid") throw new Error(`Token da integração não está válido (status: ${integration.token_status})`);
  if (!integration.pixel_id) throw new Error("Integração sem pixel_id configurado");

  const { data: accessToken, error: tokenError } = await admin.rpc("get_decrypted_secret", {
    p_secret_id: integration.access_token_secret_id,
  });
  if (tokenError || !accessToken) throw new Error("Não foi possível recuperar o access token do Vault");

  let click: { fbc: string | null; fbp: string | null; ip: string | null; user_agent: string | null } | null = null;
  if (order.tracking_click_id) {
    const { data } = await admin
      .from("tracking_clicks")
      .select("fbc, fbp, ip, user_agent")
      .eq("id", order.tracking_click_id)
      .single();
    click = data;
  }

  const rawPayload = (order.raw_payload ?? {}) as Record<string, unknown>;
  const customer = order.customer_id
    ? (await admin.from("customers").select("email_hash, phone_hash, external_id").eq("id", order.customer_id).single()).data
    : null;

  const userData: Record<string, unknown> = {};
  if (customer?.email_hash) userData.em = [customer.email_hash];
  if (customer?.phone_hash) userData.ph = [customer.phone_hash];
  if (customer?.external_id) userData.external_id = [customer.external_id];

  const fbc = click?.fbc ?? (rawPayload.fbc as string | undefined) ?? null;
  const fbp = click?.fbp ?? (rawPayload.fbp as string | undefined) ?? null;
  if (fbc) userData.fbc = fbc;
  if (fbp) userData.fbp = fbp;
  if (click?.ip) userData.client_ip_address = click.ip;
  if (click?.user_agent) userData.client_user_agent = click.user_agent;

  const eventPayload: Record<string, unknown> = {
    data: [
      {
        event_name: "Purchase",
        event_time: Math.floor(new Date(order.created_at as string).getTime() / 1000),
        event_id: order.order_id,
        action_source: "website",
        user_data: userData,
        custom_data: { value: Number(order.value), currency: order.currency },
      },
    ],
  };
  if (integration.test_event_code) {
    eventPayload.test_event_code = integration.test_event_code;
  }

  const url = `https://graph.facebook.com/${META_GRAPH_VERSION}/${integration.pixel_id}/events?access_token=${encodeURIComponent(accessToken)}`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(eventPayload),
  });
  const responseBody = await response.json();

  if (!response.ok || responseBody.error) {
    throw new Error(responseBody.error?.message ?? `Meta retornou HTTP ${response.status}`);
  }
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
