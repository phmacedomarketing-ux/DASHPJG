import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

/*
 * Sincronização de gasto de campanhas (PRD 5.8).
 * Disparada periodicamente pelo pg_cron (via pg_net), mesmo padrão de
 * send-conversion — não pública para uso externo.
 *
 * Para cada ad_integration ativa (platform=meta, token válido, fora de
 * backoff): busca insights por anúncio dos últimos 7 dias (para pegar
 * correções de atribuição que a Meta aplica com atraso) e grava em
 * campaign_spend. Também atualiza token_status quando a Meta acusa
 * token expirado/revogado, e registra o resultado em
 * ad_account_status_log — isso é o sinal antecedente de restrição de
 * conta que o PRD pede para monitorar.
 */

const META_GRAPH_VERSION = "v20.0";
const MAX_PAGES = 20;

type Admin = ReturnType<typeof createClient>;

interface MetaInsightRow {
  campaign_id: string;
  adset_id?: string;
  ad_id?: string;
  spend?: string;
  impressions?: string;
  clicks?: string;
  date_start: string;
}

interface MetaError {
  code?: number;
  error_subcode?: number;
  message?: string;
}

Deno.serve(async () => {
  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(supabaseUrl, serviceRoleKey);

  const { data: integrations, error: integrationsError } = await admin
    .from("ad_integrations")
    .select("*")
    .eq("platform", "meta")
    .eq("token_status", "valid")
    .or(`sync_backoff_until.is.null,sync_backoff_until.lte.${new Date().toISOString()}`);

  if (integrationsError) return json({ error: integrationsError.message }, 500);

  let synced = 0;
  let skipped = 0;
  const errors: string[] = [];

  for (const integration of integrations ?? []) {
    try {
      await syncOne(admin, integration);
      synced++;
    } catch (e) {
      errors.push(`${integration.id}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  return json({ synced, skipped, total: integrations?.length ?? 0, errors }, 200);
});

async function syncOne(admin: Admin, integration: Record<string, unknown>): Promise<void> {
  const integrationId = integration.id as string;
  const accountId = integration.account_id as string;
  const adAccountId = integration.ad_account_id as string;

  const { data: accessToken, error: tokenError } = await admin.rpc("get_decrypted_secret", {
    p_secret_id: integration.access_token_secret_id,
  });
  if (tokenError || !accessToken) {
    await logStatus(admin, accountId, integrationId, "error", { message: "Não foi possível recuperar o token do Vault" });
    return;
  }

  const rows: MetaInsightRow[] = [];
  let url: string | null =
    `https://graph.facebook.com/${META_GRAPH_VERSION}/${adAccountId}/insights` +
    `?level=ad&fields=campaign_id,adset_id,ad_id,spend,impressions,clicks` +
    `&time_increment=1&date_preset=last_7d&limit=500` +
    `&access_token=${encodeURIComponent(accessToken as string)}`;

  let page = 0;
  while (url && page < MAX_PAGES) {
    const response = await fetch(url);
    const body = await response.json();

    if (!response.ok || body.error) {
      await handleMetaError(admin, accountId, integrationId, body.error as MetaError, response.status);
      return;
    }

    rows.push(...(body.data ?? []));
    url = body.paging?.next ?? null;
    page++;
  }

  if (rows.length > 0) {
    const upsertRows = rows.map((r) => ({
      account_id: accountId,
      ad_integration_id: integrationId,
      campaign_id: r.campaign_id,
      adset_id: r.adset_id ?? null,
      ad_id: r.ad_id ?? null,
      spend: Number(r.spend ?? 0),
      impressions: Number(r.impressions ?? 0),
      clicks: Number(r.clicks ?? 0),
      date: r.date_start,
    }));

    const { error: upsertError } = await admin
      .from("campaign_spend")
      .upsert(upsertRows, { onConflict: "ad_integration_id,campaign_id,adset_id,ad_id,date" });

    if (upsertError) throw new Error(`Falha ao gravar campaign_spend: ${upsertError.message}`);
  }

  await admin
    .from("ad_integrations")
    .update({ last_validated_at: new Date().toISOString(), sync_consecutive_rate_limits: 0, sync_backoff_until: null })
    .eq("id", integrationId);

  await logStatus(admin, accountId, integrationId, "ok", { rows: rows.length });
}

async function handleMetaError(
  admin: Admin,
  accountId: string,
  integrationId: string,
  error: MetaError | undefined,
  httpStatus: number,
): Promise<void> {
  const code = error?.code;
  const message = error?.message ?? `HTTP ${httpStatus}`;

  if (code === 190) {
    // OAuthException — token expirado ou revogado.
    const status = error?.error_subcode === 463 ? "expired" : "revoked";
    await admin.from("ad_integrations").update({ token_status: status }).eq("id", integrationId);
    await logStatus(admin, accountId, integrationId, "auth_error", { message, code, error_subcode: error?.error_subcode });
    return;
  }

  if (code !== undefined && [4, 17, 32, 613].includes(code)) {
    // Rate limit — backoff exponencial (cap 4h), nunca martela a API.
    const { data: current } = await admin
      .from("ad_integrations")
      .select("sync_consecutive_rate_limits")
      .eq("id", integrationId)
      .single();
    const consecutive = (current?.sync_consecutive_rate_limits ?? 0) + 1;
    const backoffMinutes = Math.min(15 * 2 ** (consecutive - 1), 240);
    await admin
      .from("ad_integrations")
      .update({
        sync_consecutive_rate_limits: consecutive,
        sync_backoff_until: new Date(Date.now() + backoffMinutes * 60_000).toISOString(),
      })
      .eq("id", integrationId);
    await logStatus(admin, accountId, integrationId, "rate_limited", { message, code, backoffMinutes });
    return;
  }

  await logStatus(admin, accountId, integrationId, "error", { message, code });
}

async function logStatus(
  admin: Admin,
  accountId: string,
  integrationId: string,
  status: string,
  detail: Record<string, unknown>,
): Promise<void> {
  await admin.from("ad_account_status_log").insert({
    account_id: accountId,
    ad_integration_id: integrationId,
    status,
    detail,
  });
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
