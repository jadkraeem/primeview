// PrimeView — بطاقة تعريف تطبيق المنيو (Web App Manifest) باسم المقهى نفسه: ?c=<رابط المقهى>
// لماذا من الخادم؟ كل مقهى تطبيق مستقل (id وstart_url يحملان رابطه)، والآيفون لا ينقل ذاكرة المتصفح إلى التطبيق المثبّت،
// فيجب أن يكون رابط المقهى داخل البطاقة. لا رقم طاولة هنا: الطاولة من رمز QR فقط.
// يقرأ public_menu بالمفتاح العام (نفس ما يراه أي زبون)، بلا مفتاح سري.
const SITE = "https://jadkraeem.github.io/primeview/m/";

Deno.serve(async (req) => {
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Content-Type": "application/manifest+json; charset=utf-8",
    "Cache-Control": "public, max-age=86400",
  };
  if (req.method !== "GET") return new Response(null, { status: req.method === "OPTIONS" ? 204 : 405, headers });
  const slug = (new URL(req.url).searchParams.get("c") ?? "").trim().toLowerCase();
  if (!/^[a-z0-9-]{3,60}$/.test(slug)) return new Response('{"error":"bad slug"}', { status: 400, headers });

  const key = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/rest/v1/rpc/public_menu`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_slug: slug }),
  });
  const name = res.ok ? (await res.json())?.cafe?.name : null;
  if (!name) return new Response('{"error":"not found"}', { status: 404, headers: { ...headers, "Cache-Control": "no-store" } });

  const url = `${SITE}?c=${encodeURIComponent(slug)}`;
  return new Response(JSON.stringify({
    id: url,
    name: `${name} — المنيو`,
    short_name: name,
    description: `منيو ${name}`,
    lang: "ar",
    dir: "rtl",
    start_url: url,
    scope: SITE,
    display: "standalone",
    background_color: "#032e24",
    theme_color: "#032e24",
    icons: [
      { src: `${SITE}icons/icon-192.png`, sizes: "192x192", type: "image/png" },
      { src: `${SITE}icons/icon-512.png`, sizes: "512x512", type: "image/png" },
      { src: `${SITE}icons/icon-maskable-512.png`, sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  }), { headers });
});
