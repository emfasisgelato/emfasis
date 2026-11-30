// Συγχρονισμός παραστατικών αγορών από myDATA (ΑΑΔΕ) — έκδοση 2 (μαζικές εγγραφές, όριο χρόνου)
import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import {
  fmtDate, matchKey, parseEInvoice, parseRequestedDocs, ParsedInvoice, ParsedLine, round, SupplierInfo,
} from "./parse.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const BUDGET_MS = 115_000;      // όριο χρόνου εκτέλεσης
const DEFAULT_PAGES_PER_RUN = 3; // όριο CPU ~2s ανά εκτέλεση
const MAX_ITEM_ATTEMPTS = 4;
const SINGLE_NOTIF_MAX = 10;    // πάνω από τόσα νέα → μία συνοπτική ειδοποίηση
const PRICE_ALERT_DAYS = 21;    // ειδοποίηση τιμής μόνο για πρόσφατα τιμολόγια

type Cfg = Record<string, string>;
const chunk = <T,>(a: T[], n: number) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const started = Date.now();
  const timeLeft = () => BUDGET_MS - (Date.now() - started);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  const { data: cfg } = await db.rpc("get_private_config");
  const config: Cfg = cfg ?? {};

  // Πρόσβαση: cron token ή συνδεδεμένος χρήστης-μέλος
  const cronToken = req.headers.get("x-cron-token");
  let allowed = !!cronToken && cronToken === config.cron_token;
  if (!allowed) {
    const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (jwt) {
      const { data } = await db.auth.getUser(jwt);
      const email = data?.user?.email?.toLowerCase();
      if (email) {
        const { data: m } = await db.from("members").select("email").ilike("email", email).maybeSingle();
        allowed = !!m;
      }
    }
  }
  if (!allowed) return json({ error: "unauthorized" }, 401);

  const body = await req.json().catch(() => ({}));
  const action = body?.action ?? "sync";

  if (action === "test_push") {
    const sent = await sendPush(db, config, "Δοκιμή ειδοποίησης", "Οι ειδοποιήσεις λειτουργούν σωστά.", "/");
    return json({ ok: true, sent });
  }
  if (action === "retry_items") {
    await db.from("invoices").update({ items_status: "pending", items_attempts: 0, items_error: null }).eq("id", body.invoice_id);
    const r = await fetchItems(db, config, await getState(db), timeLeft, [body.invoice_id]);
    return json({ ok: true, ...r });
  }
  if (action === "enrich") {
    const r = await enrichSuppliers(db, timeLeft, Number(body.limit ?? 60));
    return json({ ok: true, ...r });
  }

  if (!config.mydata_user_id || !config.mydata_subscription_key) {
    await db.from("sync_state").update({ last_run_at: new Date().toISOString(), last_error: "Δεν έχουν οριστεί οι κωδικοί myDATA" }).eq("id", 1);
    return json({ ok: false, error: "missing_credentials" });
  }

  const { data: locked } = await db.rpc("try_sync_lock", { p_seconds: 125 });
  if (!locked) return json({ ok: true, skipped: "already_running" });

  const result: Record<string, unknown> = {};
  try {
    await db.from("sync_state").update({ last_run_at: new Date().toISOString() }).eq("id", 1);
    Object.assign(result, await syncDocs(db, config, await getState(db), timeLeft, Number(body.max_pages ?? DEFAULT_PAGES_PER_RUN)));
    if (timeLeft() > 20_000) Object.assign(result, await enrichSuppliers(db, timeLeft, Number(body.max_vies ?? 30)));
    if (timeLeft() > 15_000 && !result.more_pages) Object.assign(result, await fetchItems(db, config, await getState(db), timeLeft, undefined, Number(body.max_items ?? 25)));
    await db.from("sync_state").update({
      last_ok_at: new Date().toISOString(), last_error: null, last_new_count: result.new_invoices as number,
    }).eq("id", 1);
  } catch (e) {
    const msg = String((e as Error)?.message ?? e).slice(0, 1000);
    await db.from("sync_state").update({ last_error: msg }).eq("id", 1);
    result.ok = false; result.error = msg;
  } finally {
    await db.rpc("release_sync_lock");
  }
  result.ms = Date.now() - started;
  return json({ ok: result.ok ?? true, ...result });
});

async function getState(db: SupabaseClient) {
  const { data } = await db.from("sync_state").select("*").eq("id", 1).single();
  return data;
}
const baseUrl = (env: string) => env === "dev" ? "https://mydataapidev.aade.gr" : "https://mydatapi.aade.gr/myDATA";
const aadeHeaders = (c: Cfg) => ({ "aade-user-id": c.mydata_user_id, "ocp-apim-subscription-key": c.mydata_subscription_key });

/* ---------------- Λήψη παραστατικών ---------------- */
async function syncDocs(db: SupabaseClient, config: Cfg, state: any, timeLeft: () => number, maxPages: number) {
  let newIds: number[] = [];
  let cancelCount = 0, pages = 0, seen = 0;
  let pendingMax = BigInt(state.pending_max_mark ?? 0);
  let npk: string | null = state.next_partition_key;
  let nrk: string | null = state.next_row_key;
  let finished = false;

  while (pages < maxPages && timeLeft() > 30_000) {
    pages++;
    const params = new URLSearchParams({
      mark: String(state.last_mark ?? 0),
      dateFrom: fmtDate(new Date(state.start_date)),
      dateTo: fmtDate(new Date()),
    });
    if (npk) params.set("nextPartitionKey", npk);
    if (nrk) params.set("nextRowKey", nrk);
    const res = await fetch(`${baseUrl(state.environment)}/RequestDocs?${params}`, {
      headers: aadeHeaders(config), signal: AbortSignal.timeout(45_000),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`myDATA ${res.status}: ${text.slice(0, 300)}`);
    const docs = parseRequestedDocs(text);
    seen += docs.invoices.length;

    for (const inv of docs.invoices) if (BigInt(inv.mark) > pendingMax) pendingMax = BigInt(inv.mark);
    newIds = newIds.concat(await ingest(db, docs.invoices));

    for (const c of docs.cancellations) {
      const { data } = await db.from("invoices").update({ cancelled: true, cancellation_mark: c.cancellation_mark })
        .eq("mark", c.invoice_mark).select("id");
      if (data?.length) cancelCount++;
    }

    npk = docs.nextPartitionKey;
    nrk = docs.nextRowKey;
    if (!npk) { finished = true; break; }
    await db.from("sync_state").update({
      next_partition_key: npk, next_row_key: nrk, pending_max_mark: pendingMax.toString(),
    }).eq("id", 1);
  }

  if (finished) {
    const last = BigInt(state.last_mark ?? 0);
    await db.from("sync_state").update({
      last_mark: (pendingMax > last ? pendingMax : last).toString(), pending_max_mark: 0,
      next_partition_key: null, next_row_key: null,
    }).eq("id", 1);
  }

  await notifyNew(db, config, newIds);
  return { new_invoices: newIds.length, seen, cancellations: cancelCount, pages, more_pages: !finished };
}

/** Μαζική αποθήκευση μιας σελίδας παραστατικών. Επιστρέφει τα id των νέων. */
async function ingest(db: SupabaseClient, invs: ParsedInvoice[]): Promise<number[]> {
  if (!invs.length) return [];
  // προμηθευτές
  const sups = [...new Map(invs.map((i) => [i.supplier_vat, { vat: i.supplier_vat, country: i.supplier_country ?? "GR" }])).values()];
  for (const c of chunk(sups, 500)) {
    const { error } = await db.from("suppliers").upsert(c, { onConflict: "vat", ignoreDuplicates: true });
    if (error) throw new Error("DB suppliers: " + error.message);
  }
  // καταστήματα που αναφέρονται αλλά δεν υπάρχουν (μόνο >0)
  const brs = [...new Set(invs.map((i) => i.branch_no).filter((b) => b > 0))];
  if (brs.length) {
    await db.from("branches").upsert(brs.map((b) => ({ branch_no: b, name: `Υποκατάστημα ${b}` })),
      { onConflict: "branch_no", ignoreDuplicates: true });
  }
  // τιμολόγια (το κατάστημα το υπολογίζει trigger στη βάση)
  const byMark = new Map(invs.map((i) => [i.mark, i]));
  const inserted: { id: number; mark: string }[] = [];
  for (const c of chunk([...byMark.values()], 200)) {
    const { data, error } = await db.from("invoices").upsert(c.map((inv) => ({
      mark: inv.mark, uid: inv.uid, supplier_vat: inv.supplier_vat, supplier_branch: inv.supplier_branch,
      series: inv.series, aa: inv.aa, issue_date: inv.issue_date,
      inv_type: inv.inv_type, currency: inv.currency, total_net: inv.total_net, total_vat: inv.total_vat,
      total_gross: inv.total_gross, download_url: inv.download_url, qr_url: inv.qr_url,
      items_status: inv.download_url ? "pending" : "unavailable", raw: inv.raw,
    })), { onConflict: "mark", ignoreDuplicates: true }).select("id,mark");
    if (error) throw new Error("DB invoices: " + error.message);
    for (const r of data ?? []) inserted.push({ id: r.id, mark: String(r.mark) });
  }
  // γραμμές myDATA για τα νέα
  const lineSets = inserted.map((r) => {
    const inv = byMark.get(r.mark);
    return inv ? { invoiceId: r.id, supplierVat: inv.supplier_vat, lines: inv.lines } : null;
  }).filter(Boolean) as { invoiceId: number; supplierVat: string; lines: ParsedLine[] }[];
  await insertLinesBulk(db, lineSets, "mydata");
  return inserted.map((r) => r.id);
}

async function insertLinesBulk(
  db: SupabaseClient, sets: { invoiceId: number; supplierVat: string; lines: ParsedLine[] }[], source: string,
) {
  const prodMap = new Map<string, any>();
  for (const s of sets) for (const l of s.lines) {
    const key = matchKey(l);
    if (key) prodMap.set(`${s.supplierVat}|${key}`, { supplier_vat: s.supplierVat, match_key: key, code: l.item_code, name: l.description, unit: l.unit });
  }
  const ids = new Map<string, number>();
  for (const c of chunk([...prodMap.values()], 500)) {
    const { data, error } = await db.from("products").upsert(c, { onConflict: "supplier_vat,match_key" })
      .select("id,supplier_vat,match_key");
    if (error) throw new Error("DB products: " + error.message);
    for (const p of data ?? []) ids.set(`${p.supplier_vat}|${p.match_key}`, p.id);
  }
  const rows: any[] = [];
  for (const s of sets) for (const l of s.lines) {
    const key = matchKey(l);
    rows.push({ invoice_id: s.invoiceId, ...l, product_id: key ? ids.get(`${s.supplierVat}|${key}`) ?? null : null, source });
  }
  for (const c of chunk(rows, 1000)) {
    const { error } = await db.from("invoice_lines").insert(c);
    if (error) throw new Error("DB lines: " + error.message);
  }
}

async function notifyNew(db: SupabaseClient, config: Cfg, ids: number[]) {
  if (!ids.length) return;
  const { data: rows0 } = await db.from("invoices")
    .select("id,supplier_vat,branch_no,series,aa,total_gross,issue_date,suppliers(name)").in("id", ids.slice(0, 500));
  const { data: brs } = await db.from("branches").select("branch_no,name");
  const bmap = new Map((brs ?? []).map((b: any) => [b.branch_no, b.name]));
  const rows = (rows0 ?? []).map((r: any) => ({ ...r, branches: r.branch_no === null ? null : { name: bmap.get(r.branch_no) } }));
  const label = (r: any) => r.suppliers?.name ?? `ΑΦΜ ${r.supplier_vat}`;
  if (ids.length <= SINGLE_NOTIF_MAX) {
    await db.from("notifications").insert((rows ?? []).map((r: any) => ({
      invoice_id: r.id, kind: "new_invoice", title: `Νέο τιμολόγιο: ${label(r)}`,
      body: `${r.branches?.name ?? "Χωρίς κατάστημα"} · ${r.series ?? ""} ${r.aa ?? ""} · ${fmtEur(r.total_gross)}`,
    })));
    if (ids.length === 1 && rows?.[0]) {
      const r: any = rows[0];
      await sendPush(db, config, `Νέο τιμολόγιο: ${label(r)}`, `${r.branches?.name ?? "Χωρίς κατάστημα"} · ${fmtEur(r.total_gross)}`, `/#/invoice/${r.id}`);
    } else {
      await sendPush(db, config, `${ids.length} νέα τιμολόγια`, "Πάτα για να τα δεις.", "/#/invoices");
    }
  } else {
    const dates = (rows ?? []).map((r: any) => r.issue_date).filter(Boolean).sort();
    await db.from("notifications").insert({
      kind: "new_invoice", title: `${ids.length} νέα τιμολόγια κατέβηκαν`,
      body: dates.length ? `Από ${dates[0]} έως ${dates[dates.length - 1]}` : null,
    });
    await sendPush(db, config, `${ids.length} νέα τιμολόγια`, "Πάτα για να τα δεις.", "/#/invoices");
  }
}

/* ---------------- Στοιχεία προμηθευτών (VIES) ---------------- */
function parseViesAddress(a: string | null) {
  if (!a) return { address: null, postal_code: null, city: null };
  const parts = a.split(/\s{2,}|\n/).map((s) => s.trim()).filter(Boolean);
  let postal_code: string | null = null, city: string | null = null;
  const rest: string[] = [];
  for (const p of parts) {
    const m = p.match(/^(\d{3}\s?\d{2})\s*-\s*(.+)$/);
    if (m) { postal_code = m[1].replace(/\s/g, ""); city = m[2].trim(); } else rest.push(p);
  }
  return { address: rest.join(", ") || null, postal_code, city };
}

async function enrichSuppliers(db: SupabaseClient, timeLeft: () => number, limit: number) {
  const { data: sups } = await db.from("suppliers").select("vat,name,name_source,country,address,city,postal_code")
    .is("vies_checked_at", null).limit(limit);
  let ok = 0, invalid = 0, failed = 0;
  for (const s of sups ?? []) {
    if (timeLeft() < 12_000) break;
    const cc = (s.country ?? "GR") === "GR" ? "EL" : s.country;
    try {
      const res = await fetch(`https://ec.europa.eu/taxation_customs/vies/rest-api/ms/${cc}/vat/${encodeURIComponent(s.vat)}`,
        { signal: AbortSignal.timeout(8000) });
      if (!res.ok) { failed++; continue; }
      const j = await res.json();
      const patch: Record<string, unknown> = { vies_checked_at: new Date().toISOString() };
      if (j.isValid) {
        const names = String(j.name ?? "").split("||").map((x: string) => x.trim()).filter((x: string) => x && x !== "---");
        const legal = names[0] ?? null, trade = names[1] ?? null;
        patch.legal_name = legal;
        patch.trade_name = trade;
        if (!s.name || s.name_source === "none") { patch.name = trade || legal; patch.name_source = "vies"; }
        const addr = parseViesAddress(j.address);
        if (!s.address) patch.address = addr.address;
        if (!s.city) patch.city = addr.city;
        if (!s.postal_code) patch.postal_code = addr.postal_code;
        patch.details_source = "vies";
        ok++;
      } else invalid++;
      await db.from("suppliers").update(patch).eq("vat", s.vat);
    } catch { failed++; }
  }
  return { vies_ok: ok, vies_invalid: invalid, vies_failed: failed };
}

/* ---------------- Ηλεκτρονικά τιμολόγια παρόχων (είδη + στοιχεία προμηθευτή) ---------------- */
function candidateUrls(u: string): string[] {
  const base = u.replace(/\/(pdf|mydata|en16931)\/?$/i, "");
  return [`${base}/EN16931`, `${base}/myDATA`];
}

async function fetchItems(db: SupabaseClient, config: Cfg, state: any, timeLeft: () => number, onlyIds?: number[], maxItems = 25) {
  let q = db.from("invoices").select("id,supplier_vat,download_url,items_attempts,issue_date")
    .eq("items_status", "pending").not("download_url", "is", null)
    .order("issue_date", { ascending: false }).limit(maxItems);
  if (onlyIds) q = q.in("id", onlyIds);
  const { data: pending } = await q;
  let ok = 0, failed = 0;
  const alertPct = Number(state?.price_alert_pct ?? 5);
  const recent = new Date(Date.now() - PRICE_ALERT_DAYS * 864e5).toISOString().slice(0, 10);

  for (const inv of pending ?? []) {
    if (timeLeft() < 12_000) break;
    let parsed = null, lastErr = "", provider = "";
    for (const url of candidateUrls(inv.download_url)) {
      try {
        const host = new URL(url).hostname;
        provider = host;
        const headers: Record<string, string> = { Accept: "application/xml, text/xml, */*" };
        if (host.endsWith("aade.gr")) Object.assign(headers, aadeHeaders(config));
        const res = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) });
        const text = await res.text();
        if (!res.ok) { lastErr = `${res.status} ${text.slice(0, 120)}`; continue; }
        if (!text.trimStart().startsWith("<") || /^\s*<!doctype html/i.test(text)) { lastErr = "όχι XML"; continue; }
        const p = parseEInvoice(text);
        if (p && p.lines.length) { parsed = p; break; }
        lastErr = "δεν βρέθηκαν γραμμές";
      } catch (e) {
        lastErr = String((e as Error).message ?? e).slice(0, 200);
      }
    }
    if (!parsed) {
      const attempts = (inv.items_attempts ?? 0) + 1;
      await db.from("invoices").update({
        items_attempts: attempts, items_error: lastErr,
        items_status: attempts >= MAX_ITEM_ATTEMPTS ? "error" : "pending",
      }).eq("id", inv.id);
      failed++;
      continue;
    }
    await db.from("invoice_lines").delete().eq("invoice_id", inv.id);
    await insertLinesBulk(db, [{ invoiceId: inv.id, supplierVat: inv.supplier_vat, lines: parsed.lines }], "einvoice");
    await updateSupplierFromEInvoice(db, inv.supplier_vat, parsed.supplier_name, parsed.supplier, provider);
    await db.from("invoices").update({ items_status: "ok", items_error: null }).eq("id", inv.id);
    ok++;
    if (inv.issue_date && inv.issue_date >= recent) await checkPriceChanges(db, config, inv.id, alertPct);
  }
  return { items_ok: ok, items_failed: failed };
}

async function updateSupplierFromEInvoice(db: SupabaseClient, vat: string, name: string | null, info: SupplierInfo | undefined, provider: string) {
  const { data: s } = await db.from("suppliers").select("*").eq("vat", vat).single();
  if (!s) return;
  const patch: Record<string, unknown> = {};
  if (!s.einvoice_provider && provider) patch.einvoice_provider = provider;
  if (name && (!s.name || s.name_source === "none")) { patch.name = name; patch.name_source = "einvoice"; }
  if (info) {
    for (const k of ["legal_name", "trade_name", "address", "city", "postal_code", "phone", "email", "website"] as const) {
      if (!s[k] && info[k]) patch[k] = info[k];
    }
  }
  if (Object.keys(patch).length) await db.from("suppliers").update(patch).eq("vat", vat);
}

async function checkPriceChanges(db: SupabaseClient, config: Cfg, invoiceId: number, pct: number) {
  const { data: inv } = await db.from("invoices").select("issue_date,supplier_vat").eq("id", invoiceId).single();
  const { data: lines } = await db.from("invoice_lines").select("product_id,unit_price,description")
    .eq("invoice_id", invoiceId).not("product_id", "is", null).not("unit_price", "is", null);
  const changes: string[] = [];
  for (const l of lines ?? []) {
    const { data: prev } = await db.from("price_history").select("unit_price")
      .eq("product_id", l.product_id).neq("invoice_id", invoiceId).lte("issue_date", inv!.issue_date)
      .order("issue_date", { ascending: false }).order("invoice_id", { ascending: false }).limit(1);
    const p = prev?.[0];
    if (!p || !p.unit_price) continue;
    const diff = ((Number(l.unit_price) - Number(p.unit_price)) / Number(p.unit_price)) * 100;
    if (Math.abs(diff) >= pct) {
      changes.push(`${l.description ?? "Είδος"}: ${fmtEur(p.unit_price)} → ${fmtEur(l.unit_price)} (${diff > 0 ? "+" : ""}${round(diff, 1)}%)`);
    }
  }
  if (changes.length) {
    const { data: s } = await db.from("suppliers").select("name").eq("vat", inv!.supplier_vat).single();
    const title = `Αλλαγή τιμών: ${s?.name ?? inv!.supplier_vat}`;
    const body = changes.slice(0, 5).join("\n") + (changes.length > 5 ? `\n+${changes.length - 5} ακόμη` : "");
    await db.from("notifications").insert({ invoice_id: invoiceId, kind: "price_change", title, body });
    await sendPush(db, config, title, body, `/#/invoice/${invoiceId}`);
  }
}

async function sendPush(db: SupabaseClient, config: Cfg, title: string, body: string, url: string) {
  if (!config.vapid_public || !config.vapid_private) return 0;
  webpush.setVapidDetails(config.vapid_subject ?? "mailto:admin@example.com", config.vapid_public, config.vapid_private);
  const { data: subs } = await db.from("push_subscriptions").select("*");
  let sent = 0;
  for (const s of subs ?? []) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({ title, body, url }), { TTL: 60 * 60 * 24 });
      sent++;
    } catch (e: any) {
      if (e?.statusCode === 404 || e?.statusCode === 410) await db.from("push_subscriptions").delete().eq("id", s.id);
    }
  }
  return sent;
}

function fmtEur(n: number | null | undefined) {
  if (n === null || n === undefined) return "—";
  return new Intl.NumberFormat("el-GR", { style: "currency", currency: "EUR" }).format(Number(n));
}
