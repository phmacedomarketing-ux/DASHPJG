import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const META_GRAPH_VERSION = "v20.0";

// Chamada direto do navegador (tela Integrações) — sem isso o preflight
// OPTIONS falha e o navegador bloqueia a requisição antes de sair
// (supabase-js reporta como "Failed to send a request to the Edge Function",
// sem detalhe nenhum, porque o fetch() nem chega a completar).
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) {
    return json({ error: "Missing Authorization header" }, 401);
  }

  let body: { ad_account_id?: string; pixel_id?: string; access_token?: string };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  const { ad_account_id, pixel_id, access_token } = body;
  if (!ad_account_id || !access_token) {
    return json({ error: "ad_account_id e access_token são obrigatórios" }, 400);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

  // Cliente no contexto do usuário chamador — usado só para descobrir a
  // account dele (RLS garante que só enxerga a própria).
  const supabaseUser = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });

  const { data: userData, error: userError } = await supabaseUser.auth.getUser();
  if (userError || !userData.user) {
    return json({ error: "Usuário não autenticado" }, 401);
  }

  const { data: account, error: accountError } = await supabaseUser
    .from("accounts")
    .select("id")
    .single();
  if (accountError || !account) {
    return json({ error: "Conta não encontrada para este usuário" }, 404);
  }

  // Validação da credencial (PRD 5.2): testa uma chamada real à Graph API
  // antes de salvar qualquer coisa.
  const metaUrl = `https://graph.facebook.com/${META_GRAPH_VERSION}/${ad_account_id}?fields=id,name&access_token=${encodeURIComponent(access_token)}`;
  const metaResponse = await fetch(metaUrl);
  const metaBody = await metaResponse.json();

  if (!metaResponse.ok || metaBody.error) {
    return json(
      {
        error: "Falha ao validar credencial no Meta",
        detail: metaBody.error?.message ?? `HTTP ${metaResponse.status}`,
      },
      400,
    );
  }

  // Service role: única identidade autorizada a gravar o token no Vault
  // (via RPC SECURITY DEFINER restrita a service_role — ver migration
  // create_ad_integration_with_secret_fn).
  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

  const { data: integration, error: insertError } = await supabaseAdmin
    .rpc("create_ad_integration_with_secret", {
      p_account_id: account.id,
      p_platform: "meta",
      p_ad_account_id: ad_account_id,
      p_pixel_id: pixel_id ?? null,
      p_secret: access_token,
    })
    .single();

  if (insertError) {
    return json({ error: "Falha ao salvar integração", detail: insertError.message }, 500);
  }

  // access_token_secret_id fica no retorno (é só um id, não o segredo) —
  // removemos por precaução mesmo assim para nunca ecoar nada sensível.
  const { access_token_secret_id: _omit, ...safeIntegration } = integration as Record<string, unknown>;

  return json(safeIntegration, 201);
});

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS },
  });
}
