export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}


// 1.corsHeaders: your website (localhost:3000, later your domain) and 
// the function (supabase.co) are on different domains. Browsers block 
// calls between different domains unless the server says "allowed". 
// These headers say it. "*" allows any site, which is fine while you build. Before launch, change it to your real domain.
// 2.json(): a small helper so every reply has the same headers and format. Without it you'd repeat 4 lines in 10 places.