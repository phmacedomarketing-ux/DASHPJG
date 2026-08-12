import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

// Endpoint público (sem JWT) — chamado direto do navegador de qualquer
// visitante da página do produto, identificado pelo public_tracking_key
// (não é um segredo, é o mesmo papel que um Pixel ID do Meta).
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

interface ClickPayload {
  public_tracking_key?: string;
  click_id?: string;
  utm_source?: string | null;
  utm_medium?: string | null;
  utm_campaign?: string | null;
  utm_content?: string | null;
  utm_term?: string | null;
  campaign_id?: string | null;
  adset_id?: string | null;
  ad_id?: string | null;
  fbclid?: string | null;
  ttclid?: string | null;
  gclid?: string | null;
  fbp?: string | null;
  fbc?: string | null;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }

  if (req.method !== "POST") {
    return json({ error: "Method not allowed" }, 405);
  }

  let body: ClickPayload;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }

  const { public_tracking_key, click_id } = body;
  if (!public_tracking_key || !click_id) {
    return json({ error: "public_tracking_key e click_id são obrigatórios" }, 400);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey);

  const { data: product, error: productError } = await supabaseAdmin
    .from("products")
    .select("id, account_id")
    .eq("public_tracking_key", public_tracking_key)
    .single();

  if (productError || !product) {
    return json({ error: "Produto não encontrado" }, 404);
  }

  // IP e user agent SEMPRE capturados aqui, nunca confiar no que o
  // client-side manda (JS de navegador não tem acesso ao IP real).
  const ip = getClientIp(req);
  const userAgent = req.headers.get("user-agent");

  const { error: insertError } = await supabaseAdmin
    .from("tracking_clicks")
    .upsert(
      {
        account_id: product.account_id,
        product_id: product.id,
        click_id,
        utm_source: body.utm_source ?? null,
        utm_medium: body.utm_medium ?? null,
        utm_campaign: body.utm_campaign ?? null,
        utm_content: body.utm_content ?? null,
        utm_term: body.utm_term ?? null,
        campaign_id: body.campaign_id ?? null,
        adset_id: body.adset_id ?? null,
        ad_id: body.ad_id ?? null,
        fbclid: body.fbclid ?? null,
        ttclid: body.ttclid ?? null,
        gclid: body.gclid ?? null,
        fbp: body.fbp ?? null,
        fbc: body.fbc ?? null,
        ip,
        user_agent: userAgent,
      },
      { onConflict: "product_id,click_id", ignoreDuplicates: true },
    );

  if (insertError) {
    return json({ error: "Falha ao registrar clique", detail: insertError.message }, 500);
  }

  return json({ ok: true, click_id }, 201);
});

function getClientIp(req: Request): string | null {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return req.headers.get("cf-connecting-ip") ?? req.headers.get("x-real-ip");
}

function json(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...CORS_HEADERS },
  });
}
