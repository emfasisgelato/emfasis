// Συγχρονισμός παραστατικών αγορών από myDATA (ΑΑΔΕ)
import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import {
  fmtDate, matchKey, parseEInvoice, parseRequestedDocs, ParsedLine, round,
} from "./parse.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-token",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const MAX_PAGES_PER_RUN = 15;
const MAX_ITEM_FETCHES_PER_RUN = 20;
const MAX_ITEM_ATTEMPTS = 6;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  const { data: cfg } = await db.rpc("get_private_config");
  const config: Record<string, string> = cfg ?? {};

  // Έλεγχος πρόσβασης: είτε το cron token είτε συνδεδεμένος χρήστης-μέλος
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
    await db.from("invoices").update({ items_status: "pending", items_attempts: 0, items_error: null })
      .eq("id", body.invoice_id);
    const r = await fetchItems(db, config, await getState(db), [body.invoice_id]);
    return json({ ok: true, ...r });
  }

  // Δοκιμή ολόκληρης της ροής με δείγματα XML (μόνο από τον server, με το cron token)
  if (action === "selftest" && cronToken && cronToken === config.cron_token) {
    const realFetch = globalThis.fetch;
    const einv: Record<string, string> = body.einvoices ?? {};
    globalThis.fetch = (async (input: any, init?: any) => {
      const u = String(input instanceof Request ? input.url : input);
      if (u.includes("/RequestDocs")) return new Response(body.requestDocs ?? "", { status: 200 });
      if (/\/(EN16931|myDATA)$/.test(u)) {
        const key = u.replace(/\/(EN16931|myDATA)$/, "");
        return u.endsWith("/EN16931") && einv[key] ? new Response(einv[key]) : new Response("not found", { status: 404 });
      }
      return realFetch(input, init);
    }) as typeof fetch;
    try {
      const fake = { ...config, mydata_user_id: "test", mydata_subscription_key: "test" };
      const st = await getState(db);
      const r1 = await syncDocs(db, fake, st);
      const r2 = await fetchItems(db, fake, await getState(db));
      return json({ ok: true, ...r1, ...r2 });
    } catch (e) {
      return json({ ok: false, error: String((e as Error).message ?? e) });
    } finally {
      globalThis.fetch = realFetch;
    }
  }

  const state = await getState(db);
  await db.from("sync_state").update({ last_run_at: new Date().toISOString() }).eq("id", 1);

  if (!config.mydata_user_id || !config.mydata_subscription_key) {
    await db.from("sync_state").update({ last_error: "Δεν έχουν οριστεί οι κωδικοί myDATA" }).eq("id", 1);
    return json({ ok: false, error: "missing_credentials" });
  }

  const result: Record<string, unknown> = {};
  try {
    Object.assign(result, await syncDocs(db, config, state));
    Object.assign(result, await fetchItems(db, config, await getState(db)));
    await db.from("sync_state").update({
      last_ok_at: new Date().toISOString(), last_error: null, last_new_count: result.new_invoices as number,
    }).eq("id", 1);
  } catch (e) {
    const msg = String((e as Error)?.message ?? e).slice(0, 1000);
    await db.from("sync_state").update({ last_error: msg }).eq("id", 1);
    return json({ ok: false, error: msg, ...result }, 200);
  }
  return json({ ok: true, ...result });
});

async function getState(db: SupabaseClient) {
  const { data } = await db.from("sync_state").select("*").eq("id", 1).single();
  return data;
}

function baseUrl(env: string) {
  return env === "dev" ? "https://mydataapidev.aade.gr" : "https://mydatapi.aade.gr/myDATA";
}

function aadeHeaders(config: Record<string, string>) {
  return {
    "aade-user-id": config.mydata_user_id,
    "ocp-apim-subscription-key": config.mydata_subscription_key,
  };
}

async function syncDocs(db: SupabaseClient, config: Record<string, string>, state: any) {
  let newCount = 0;
  let cancelCount = 0;
  let pages = 0;
  let pendingMax = BigInt(state.pending_max_mark ?? 0);
  let npk: string | null = state.next_partition_key;
  let nrk: string | null = state.next_row_key;
  const newInvoiceIds: number[] = [];

  const { data: branchRows } = await db.from("branches").select("branch_no,name");
  const branchName = new Map<number, string>((branchRows ?? []).map((b: any) => [b.branch_no, b.name]));

  while (pages < MAX_PAGES_PER_RUN) {
    pages++;
    const params = new URLSearchParams({
      mark: String(state.last_mark ?? 0),
      dateFrom: fmtDate(new Date(state.start_date)),
      dateTo: fmtDate(new Date()),
    });
    if (npk) params.set("nextPartitionKey", npk);
    if (nrk) params.set("nextRowKey", nrk);
    const url = `${baseUrl(state.environment)}/RequestDocs?${params}`;
    const res = await fetch(url, { headers: aadeHeaders(config) });
    const text = await res.text();
    if (!res.ok) throw new Error(`myDATA ${res.status}: ${text.slice(0, 300)}`);

    const docs = parseRequestedDocs(text);

    for (const inv of docs.invoices) {
      if (BigInt(inv.mark) > pendingMax) pendingMax = BigInt(inv.mark);
      await db.from("suppliers").upsert(
        { vat: inv.supplier_vat, country: inv.supplier_country ?? "GR" },
        { onConflict: "vat", ignoreDuplicates: true },
      );
      if (!branchName.has(inv.branch_no)) {
        await db.from("branches").upsert(
          { branch_no: inv.branch_no, name: `Υποκατάστημα ${inv.branch_no}` },
          { onConflict: "branch_no", ignoreDuplicates: true },
        );
        branchName.set(inv.branch_no, `Υποκατάστημα ${inv.branch_no}`);
      }
      const { data: ins, error } = await db.from("invoices").upsert({
        mark: inv.mark, uid: inv.uid, supplier_vat: inv.supplier_vat, supplier_branch: inv.supplier_branch,
        branch_no: inv.branch_no, series: inv.series, aa: inv.aa, issue_date: inv.issue_date,
        inv_type: inv.inv_type, currency: inv.currency, total_net: inv.total_net, total_vat: inv.total_vat,
        total_gross: inv.total_gross, download_url: inv.download_url, qr_url: inv.qr_url,
        items_status: inv.download_url ? "pending" : "unavailable",
        raw: inv.raw,
      }, { onConflict: "mark", ignoreDuplicates: true }).select("id");
      if (error) throw new Error("DB invoices: " + error.message);
      if (!ins || ins.length === 0) continue; // υπάρχει ήδη
      const id = ins[0].id as number;
      newCount++;
      newInvoiceIds.push(id);
      if (inv.lines.length) {
        await insertLines(db, id, inv.supplier_vat, inv.lines, "mydata");
      }
      const { data: sup } = await db.from("suppliers").select("name").eq("vat", inv.supplier_vat).single();
      const supName = sup?.name ?? `ΑΦΜ ${inv.supplier_vat}`;
      const title = `Νέο τιμολόγιο: ${supName}`;
      const bodyTxt = `${branchName.get(inv.branch_no)} · ${inv.series ?? ""} ${inv.aa ?? ""} · ${fmtEur(inv.total_gross)}`;
      await db.from("notifications").insert({ invoice_id: id, kind: "new_invoice", title, body: bodyTxt });
    }

    for (const c of docs.cancellations) {
      const { data } = await db.from("invoices").update({ cancelled: true, cancellation_mark: c.cancellation_mark })
        .eq("mark", c.invoice_mark).select("id");
      if (data?.length) cancelCount++;
    }

    npk = docs.nextPartitionKey;
    nrk = docs.nextRowKey;
    if (!npk) break;
    // αποθήκευση προόδου για συνέχεια στην επόμενη εκτέλεση
    await db.from("sync_state").update({
      next_partition_key: npk, next_row_key: nrk, pending_max_mark: pendingMax.toString(),
    }).eq("id", 1);
  }

  if (!npk) {
    const newLast = pendingMax > BigInt(state.last_mark ?? 0) ? pendingMax : BigInt(state.last_mark ?? 0);
    await db.from("sync_state").update({
      last_mark: newLast.toString(), pending_max_mark: 0, next_partition_key: null, next_row_key: null,
    }).eq("id", 1);
  }

  // Push ειδοποίηση για νέα τιμολόγια
  if (newCount > 0) {
    if (newCount === 1) {
      const { data: n } = await db.from("notifications").select("title,body,invoice_id")
        .eq("invoice_id", newInvoiceIds[0]).eq("kind", "new_invoice").single();
      if (n) await sendPush(db, config, n.title, n.body ?? "", `/#/invoice/${n.invoice_id}`);
    } else {
      await sendPush(db, config, `${newCount} νέα τιμολόγια`, "Πάτα για να τα δεις.", "/#/invoices");
    }
  }
  return { new_invoices: newCount, cancellations: cancelCount, pages, more_pages: !!npk };
}

async function insertLines(
  db: SupabaseClient, invoiceId: number, supplierVat: string, lines: ParsedLine[], source: string,
) {
  const rows = [];
  for (const l of lines) {
    let productId: number | null = null;
    const key = (l.description || l.item_code) ? matchKey(l) : null;
    if (key) {
      const { data: p } = await db.from("products").upsert({
        supplier_vat: supplierVat, match_key: key, code: l.item_code, name: l.description, unit: l.unit,
      }, { onConflict: "supplier_vat,match_key", ignoreDuplicates: true }).select("id");
      if (p && p.length) productId = p[0].id;
      else {
        const { data: ex } = await db.from("products").select("id").eq("supplier_vat", supplierVat)
          .eq("match_key", key).single();
        productId = ex?.id ?? null;
      }
    }
    rows.push({ invoice_id: invoiceId, ...l, product_id: productId, source });
  }
  if (rows.length) {
    const { error } = await db.from("invoice_lines").insert(rows);
    if (error) throw new Error("DB lines: " + error.message);
  }
}

function candidateUrls(u: string): string[] {
  const base = u.replace(/\/(pdf|mydata|en16931)\/?$/i, "");
  return [`${base}/EN16931`, `${base}/myDATA`];
}

async function fetchItems(db: SupabaseClient, config: Record<string, string>, state: any, onlyIds?: number[]) {
  let q = db.from("invoices").select("id,supplier_vat,download_url,items_attempts")
    .eq("items_status", "pending").not("download_url", "is", null)
    .order("id", { ascending: true }).limit(MAX_ITEM_FETCHES_PER_RUN);
  if (onlyIds) q = q.in("id", onlyIds);
  const { data: pending } = await q;
  let ok = 0, failed = 0;
  const alertPct = Number(state?.price_alert_pct ?? 5);

  for (const inv of pending ?? []) {
    let parsed = null;
    let lastErr = "";
    for (const url of candidateUrls(inv.download_url)) {
      try {
        const host = new URL(url).hostname;
        // Οι κωδικοί ΑΑΔΕ στέλνονται μόνο σε διευθύνσεις της ΑΑΔΕ
        const headers: Record<string, string> = { Accept: "application/xml, text/xml, */*" };
        if (host.endsWith("aade.gr")) Object.assign(headers, aadeHeaders(config));
        const res = await fetch(url, { headers });
        const text = await res.text();
        if (!res.ok) { lastErr = `${res.status} ${text.slice(0, 120)}`; continue; }
        if (!text.trimStart().startsWith("<")) { lastErr = "όχι XML"; continue; }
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
    // Αντικατάσταση γραμμών myDATA με τις αναλυτικές του ηλεκτρονικού τιμολογίου
    await db.from("invoice_lines").delete().eq("invoice_id", inv.id);
    await insertLines(db, inv.id, inv.supplier_vat, parsed.lines, "einvoice");
    if (parsed.supplier_name) {
      await db.from("suppliers").update({ name: parsed.supplier_name, name_source: "einvoice" })
        .eq("vat", inv.supplier_vat).neq("name_source", "manual");
      await db.from("notifications").update({ title: `Νέο τιμολόγιο: ${parsed.supplier_name}` })
        .eq("invoice_id", inv.id).eq("kind", "new_invoice");
    }
    await db.from("invoices").update({ items_status: "ok", items_error: null }).eq("id", inv.id);
    ok++;
    await checkPriceChanges(db, config, inv.id, alertPct);
  }
  return { items_ok: ok, items_failed: failed };
}

async function checkPriceChanges(db: SupabaseClient, config: Record<string, string>, invoiceId: number, pct: number) {
  const { data: inv } = await db.from("invoices").select("issue_date,supplier_vat").eq("id", invoiceId).single();
  const { data: lines } = await db.from("invoice_lines").select("product_id,unit_price,description")
    .eq("invoice_id", invoiceId).not("product_id", "is", null).not("unit_price", "is", null);
  const changes: string[] = [];
  for (const l of lines ?? []) {
    const { data: prev } = await db.from("price_history").select("unit_price,issue_date,invoice_id")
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

async function sendPush(db: SupabaseClient, config: Record<string, string>, title: string, body: string, url: string) {
  if (!config.vapid_public || !config.vapid_private) return 0;
  webpush.setVapidDetails(config.vapid_subject ?? "mailto:admin@example.com", config.vapid_public, config.vapid_private);
  const { data: subs } = await db.from("push_subscriptions").select("*");
  let sent = 0;
  for (const s of subs ?? []) {
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({ title, body, url }),
        { TTL: 60 * 60 * 24 },
      );
      sent++;
    } catch (e: any) {
      if (e?.statusCode === 404 || e?.statusCode === 410) {
        await db.from("push_subscriptions").delete().eq("id", s.id);
      }
    }
  }
  return sent;
}

function fmtEur(n: number | null | undefined) {
  if (n === null || n === undefined) return "—";
  return new Intl.NumberFormat("el-GR", { style: "currency", currency: "EUR" }).format(Number(n));
}
