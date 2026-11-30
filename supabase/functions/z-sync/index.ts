// Λήψη Ζ ταμειακών (παραστατικά λιανικής 11.x) από myDATA — RequestTransmittedDocs
import { createClient, SupabaseClient } from "npm:@supabase/supabase-js@2";
import { fmtDate, parseRequestedDocs } from "./parse.ts";

const BUDGET_MS = 110_000;
const DEFAULT_PAGES = 3; // όριο CPU ανά εκτέλεση

Deno.serve(async (req) => {
  const started = Date.now();
  const timeLeft = () => BUDGET_MS - (Date.now() - started);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: cfg } = await db.rpc("get_private_config");
  const c: Record<string, string> = cfg ?? {};

  // πρόσβαση: cron token ή μέλος
  let allowed = !!c.cron_token && req.headers.get("x-cron-token") === c.cron_token;
  if (!allowed) {
    const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (jwt) {
      const { data } = await db.auth.getUser(jwt);
      const email = data?.user?.email?.toLowerCase();
      if (email) allowed = !!(await db.from("members").select("email").ilike("email", email).maybeSingle()).data;
    }
  }
  if (!allowed) return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401, headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" } });
  if (!c.mydata_user_id || !c.mydata_subscription_key) return json({ ok: false, error: "missing_credentials" });

  const body = await req.json().catch(() => ({}));
  const { data: locked } = await db.rpc("try_z_lock", { p_seconds: 120 });
  if (!locked) return json({ ok: true, skipped: "already_running" });

  const result: Record<string, unknown> = {};
  try {
    const { data: st } = await db.from("sync_state").select("*").eq("id", 1).single();
    await db.from("sync_state").update({ z_last_run_at: new Date().toISOString() }).eq("id", 1);
    const base = st.environment === "dev" ? "https://mydataapidev.aade.gr" : "https://mydatapi.aade.gr/myDATA";
    let npk: string | null = st.z_next_partition_key, nrk: string | null = st.z_next_row_key;
    let pendingMax = BigInt(st.z_pending_max_mark ?? 0);
    let pages = 0, seen = 0, added = 0, cancelled = 0, finished = false;
    const maxPages = Number(body.max_pages ?? DEFAULT_PAGES);

    while (pages < maxPages && timeLeft() > 30_000) {
      pages++;
      const params = new URLSearchParams({ mark: String(st.z_last_mark ?? 0), dateFrom: fmtDate(new Date(st.z_start_date)), dateTo: fmtDate(new Date()) });
      if (npk) params.set("nextPartitionKey", npk);
      if (nrk) params.set("nextRowKey", nrk);
      const res = await fetch(`${base}/RequestTransmittedDocs?${params}`, {
        headers: { "aade-user-id": c.mydata_user_id, "ocp-apim-subscription-key": c.mydata_subscription_key },
        signal: AbortSignal.timeout(45_000),
      });
      const text = await res.text();
      if (!res.ok) throw new Error(`myDATA ${res.status}: ${text.slice(0, 200)}`);
      const docs = parseRequestedDocs(text);
      seen += docs.invoices.length;
      for (const inv of docs.invoices) if (BigInt(inv.mark) > pendingMax) pendingMax = BigInt(inv.mark);

      // μόνο λιανική (11.x) = Ζ ταμειακών
      const z = docs.invoices.filter((i) => (i.inv_type ?? "").startsWith("11.") && i.issue_date);
      if (z.length) {
        const brs = [...new Set(z.map((i) => i.supplier_branch))];
        await db.from("branches").upsert(brs.map((b) => ({ branch_no: b, name: b === 0 ? "Έδρα" : `Υποκατάστημα ${b}` })), { onConflict: "branch_no", ignoreDuplicates: true });
        const rows = z.map((i) => {
          const byCat = new Map<string, { cat: string; net: number; vat: number }>();
          for (const l of i.lines) {
            const k = l.vat_category ?? "?";
            const e = byCat.get(k) ?? { cat: k, net: 0, vat: 0 };
            e.net += l.net_value ?? 0; e.vat += l.vat_amount ?? 0;
            byCat.set(k, e);
          }
          return {
            mark: i.mark, uid: i.uid, branch_no: i.supplier_branch, issue_date: i.issue_date, series: i.series, aa: i.aa,
            inv_type: i.inv_type, total_net: i.total_net, total_vat: i.total_vat, total_gross: i.total_gross,
            vat_breakdown: [...byCat.values()].map((e) => ({ cat: e.cat, net: Math.round(e.net * 100) / 100, vat: Math.round(e.vat * 100) / 100 })),
          };
        });
        for (let k = 0; k < rows.length; k += 500) {
          const { data, error } = await db.from("z_reports").upsert(rows.slice(k, k + 500), { onConflict: "mark", ignoreDuplicates: true }).select("id");
          if (error) throw new Error("DB z_reports: " + error.message);
          added += data?.length ?? 0;
        }
      }
      for (const cn of docs.cancellations) {
        const { data } = await db.from("z_reports").update({ cancelled: true }).eq("mark", cn.invoice_mark).select("id");
        cancelled += data?.length ?? 0;
      }
      npk = docs.nextPartitionKey; nrk = docs.nextRowKey;
      if (!npk) { finished = true; break; }
      await db.from("sync_state").update({ z_next_partition_key: npk, z_next_row_key: nrk, z_pending_max_mark: pendingMax.toString() }).eq("id", 1);
    }
    if (finished) {
      const last = BigInt(st.z_last_mark ?? 0);
      await db.from("sync_state").update({
        z_last_mark: (pendingMax > last ? pendingMax : last).toString(), z_pending_max_mark: 0, z_next_partition_key: null, z_next_row_key: null,
      }).eq("id", 1);
    }
    await db.from("sync_state").update({ z_last_ok_at: new Date().toISOString(), z_last_error: null }).eq("id", 1);
    Object.assign(result, { ok: true, pages, seen, z_added: added, cancelled, more_pages: !finished });
  } catch (e) {
    const msg = String((e as Error)?.message ?? e).slice(0, 500);
    await db.from("sync_state").update({ z_last_error: msg }).eq("id", 1);
    Object.assign(result, { ok: false, error: msg });
  } finally {
    await db.rpc("release_z_lock");
  }
  result.ms = Date.now() - started;
  return json(result);
});

function json(b: unknown) {
  return new Response(JSON.stringify(b), { headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" } });
}
