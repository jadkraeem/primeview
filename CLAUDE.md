# PrimeView — برايم فيو

Website of PrimeView, our website and app design company (global-company standards). Live at https://jadkraeem.github.io/primeview/ (GitHub Pages, repo jadkraeem/primeview).

## Working with the owner
- Beginner: explain in simple Arabic, work in phases, ask before anything destructive.
- Mr Black (folder Desktop/cafeteria) was a trial: its backend was removed 2026-12-09; the code stays only as a template and as the source of [demo/](demo/). The Supabase project (ref wsgpvqwapdpmpqsdjbks) is now PrimeView-only. Daily Dose has its own separate project: never touch it from here.

## Stack
- Static site, no build step. **Homepage = the PrimeView template design** (2026-11-28): [index.html](index.html) + [css/pv-template.css](css/pv-template.css) + [css/pv-receipt.css](css/pv-receipt.css) (copies of the internal template CSS) + [css/v2.css](css/v2.css) + [js/v2.js](js/v2.js). Content still comes from `pv_content` (live prices) with [js/content.js](js/content.js) as fallback. The previous homepage is kept as [index-old.html](index-old.html) (noindex) for rollback; it uses [css/site.css](css/site.css) and [js/site.js](js/site.js), which the settings page also uses.
- **«صمّم باقتك» (package builder)** lives under the plans on the homepage. Module prices are in `builder.modules` (content.js default, live copy in `pv_content.data.builder`, editable in settings); each plan's `modules` lists its module ids (filled from content.js by name via `withPlanModules` when the DB copy lacks them). Orders go only through the RPC `pv_submit_order` (migration pv_0003), which recomputes the price from `pv_content` and rate-limits; `pv_orders` is readable/updatable (status, admin_note) by PrimeView admins only, no anon access. Keep module prices so each ready plan stays cheaper than the sum of its modules (the site suggests the cheaper plan).
- Never publish `templates/` (internal: package prices, client branding like Enjoy, trial photos with a non-commercial licence). It lives only on the owner's PC.
- All content (services, prices, phones, work, testimonials) lives in one object: [js/content.js](js/content.js). It loads from Supabase (`pv_` tables) and keeps content.js as fallback.

## Platform app ([app/](app/)) — one login, only the purchased modules
- Multi-tenant tables (migration pv_0004): `cafes`, `cafe_members` (owner/manager/cashier/kitchen), `subscriptions` (`modules` jsonb `{module_id: qty}`, `ends_at`), `activation_codes` (sha256 hash only, single use, 30 days). RLS on, no direct grants: everything goes through SECURITY DEFINER RPCs with `search_path=''`.
- Subscription state: `private.sub_state()` → active / grace (7 days after `ends_at`) / expired (tools lock, data kept). Future tool tables must gate RLS with `private.has_module(cafe_id, module)` and `private.member_role(cafe_id)`.
- Flow: customer orders from the builder → admin presses «تفعيل» on the order (RPC `pv_activate_order`) → code sent by WhatsApp → customer opens `/app/` → «عندي كود تفعيل». New accounts are created by the Edge Function [claim-activation](supabase/functions/claim-activation/index.ts) (service key from env only, public signup stays off, rolls back the user on failure); signed-in users call `claim_activation` directly. Admin RPCs: `pv_list_cafes`, `pv_renew_cafe`, `pv_set_cafe_modules`.
- The app uses its own auth `storageKey: 'pv-app-auth'` (separate from the settings page). Each tool is opened by adding its URL to `READY` in [app/app.js](app/app.js) as its phase ships; until then the tile shows «قريباً». Service modules (photos, promo, …) are not tiles.
- Shared app helpers live in [app/core.js](app/core.js) (sb client, esc, toast, parseNumber, fmtPrice, image compress/upload to `cafe-media`, brand colour + `--on-cafe`). Reuse them in every new tool page.
- **Menu tool (pv_0005):** `menu_categories`, `menu_items` (composite FK keeps an item in a category of the same cafe; `image_path` must sit in the cafe's own folder). Writes only via `menu_*` RPCs (`private.menu_assert_edit`: owner/manager + module active); `menu_set_available` is open to any member. Storage bucket `cafe-media` (public read, 1.5 MB, webp/jpeg/png), folder = cafe id, write policies via `private.cafe_media_ok` / `cafe_media_can_add` (600 files max). Customer page [m/](m/) reads only `public_menu(slug)` (anon) and listens on public Realtime broadcast `menu:<cafe_id>`; every menu RPC calls `private.menu_ping`. Prices are integer SYP.
- The project-scoped Supabase MCP auto-declines writes/DDL (no confirmation form in this client): give the owner the SQL to run in the SQL Editor, then verify with a read-only query.
- Phases: 1 foundation (done) → 2 menu (done) → 3 orders/kitchen/cashier → 4 accounting/inventory → 5 loyalty/NFC/AI → 6 migrate Daily Dose + Brown Café.
- Live demo of the cafe system: [demo/](demo/) (landing page) + [demo/app/](demo/app/) (copy of Mr Black's pages). The copy is made by `node tools/demo/sync.js` from Desktop/cafeteria; never edit demo/app/js or css by hand, re-run sync instead. The only demo-specific file is [demo/app/vendor/demo-backend.js](demo/app/vendor/demo-backend.js): a fake in-browser Supabase (localStorage + BroadcastChannel) that ports the SQL functions/RLS. When Mr Black adds an RPC or table, port it there too. Demo accounts manager/cashier/kitchen@demo.cafe, password demo1234; `?as=manager` auto-logs in.
- Work videos are made by [tools/video/](tools/video/) from test-account screenshots only (never real client data).
- Escape every value with `esc()` before inserting HTML; links go through `safeHref()`.

## Design
- Colors: beige background, sky blue, emerald. Only via CSS variables in site.css; light + dark themes must both look right.
- Fonts: Readex Pro (headings), IBM Plex Sans Arabic (text). Arabic, RTL, mobile-first; use logical properties.
- Animation on everything (reveal on scroll, counters, tilt, magnetic buttons), but always respect `prefers-reduced-motion`.
- Never publish fake testimonials or invented client quotes.
