import { h, render } from "https://esm.sh/preact@10.24.3";
import { useState, useEffect, useMemo, useCallback } from "https://esm.sh/preact@10.24.3/hooks";
import htm from "https://esm.sh/htm@3.1.1";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

const html = htm.bind(h);
const SUPABASE_URL = "https://aehavualcuudsiyiqpcc.supabase.co";
const SUPABASE_KEY = "sb_publishable_ZRY_k8DVNY2yNR5xK5DIdw_qF55KESR";
const sb = createClient(SUPABASE_URL, SUPABASE_KEY);

/* ---------- helpers ---------- */
const eur = (n, d = 2) => n === null || n === undefined || n === "" ? "—"
  : new Intl.NumberFormat("el-GR", { style: "currency", currency: "EUR", minimumFractionDigits: d, maximumFractionDigits: d }).format(Number(n));
const price = (n) => n === null || n === undefined ? "—" : eur(n, Number(n) < 10 && Math.round(n * 100) !== n * 100 ? 3 : 2);
const qty = (n) => n === null || n === undefined ? "—" : new Intl.NumberFormat("el-GR", { maximumFractionDigits: 3 }).format(Number(n));
const dt = (s) => s ? new Date(s.length === 10 ? s + "T00:00:00" : s).toLocaleDateString("el-GR", { day: "2-digit", month: "2-digit", year: "numeric" }) : "—";
const dtt = (s) => s ? new Date(s).toLocaleString("el-GR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—";
const pct = (a, b) => (a === null || b === null || a === undefined || b === undefined || Number(b) === 0) ? null : ((Number(a) - Number(b)) / Number(b)) * 100;
const supName = (s, vat) => (s && s.name) || `ΑΦΜ ${vat ?? s?.vat ?? ""}`;
const bname = (meta, b) => (b === null || b === undefined || b === "none") ? "Χωρίς κατάστημα" : (meta.branchMap[b] ?? `#${b}`);
const SRC_LABEL = { mydata: "από myDATA", delivery: "από δελτίο αποστολής", rule: "από κανόνα", supplier: "από προεπιλογή προμηθευτή", manual: "χειροκίνητα", fallback: "κεντρικό κατάστημα", none: "χωρίς αντιστοίχιση" };
// αριθμός παραστατικού: χωρίς κενά/παύλες/τόνους, ελληνικά και λατινικά ίδια γράμματα (Α=A, Β=B, …)
const LOOKALIKE = { "Α": "A", "Β": "B", "Ε": "E", "Ζ": "Z", "Η": "H", "Ι": "I", "Κ": "K", "Μ": "M", "Ν": "N", "Ο": "O", "Ρ": "P", "Τ": "T", "Υ": "Y", "Χ": "X" };
const normNo = (x) => String(x ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase()
  .replace(/[ΑΒΕΖΗΙΚΜΝΟΡΤΥΧ]/g, (c) => LOOKALIKE[c]).replace(/[^A-Z0-9Α-Ω]/g, "");
const matchesNo = (r, q) => {
  const n = normNo(q);
  if (!n) return true;
  const aa = normNo(r.aa), full = normNo(`${r.series ?? ""}${r.aa ?? ""}`);
  if (/^\d+$/.test(n)) return aa === n || aa.endsWith(n) || String(r.mark ?? "").includes(n) || full.includes(n);
  if (full.includes(n) || String(r.mark ?? "").includes(n)) return true;
  // γράμματα σειράς + αριθμός, χωρίς μηδενικά μπροστά (π.χ. «ΤΔΑ 12345» → ΤΔΑ-ΘΗΡ 00012345)
  const m = n.match(/^(.*?)(\d+)$/);
  if (!m) return normNo(r.series).includes(n);
  const z = (x) => x.replace(/^0+/, "");
  return normNo(r.series).includes(m[1]) && z(aa.replace(/\D/g, "")).endsWith(z(m[2]));
};
// «1.234,56» / «1234.56» / «124,3» → αριθμός
const parseAmount = (x) => {
  let t = String(x ?? "").replace(/[€\s]/g, "");
  if (!t) return null;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : null;
};
const normText = (x) => String(x ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const monthStart = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1).toISOString().slice(0, 10); };

const INV_TYPES = {
  "1.1": "Τιμολόγιο Πώλησης", "1.2": "Τιμ. Ενδοκοιν. Παραδόσεων", "1.3": "Τιμ. Τρίτων Χωρών", "1.4": "Τιμ. για λογ. τρίτων",
  "1.5": "Τιμ. Εκκαθάρισης", "1.6": "Τιμ. Συμπληρωματικό", "2.1": "Τιμολόγιο Παροχής", "2.2": "Τιμ. Παροχής Ενδοκοιν.",
  "2.3": "Τιμ. Παροχής Τρίτων Χωρών", "2.4": "Τιμ. Παροχής Συμπληρ.", "3.1": "Τίτλος Κτήσης", "3.2": "Τίτλος Κτήσης (άρνηση)",
  "5.1": "Πιστωτικό Συσχετιζόμενο", "5.2": "Πιστωτικό Μη Συσχετ.", "6.1": "Αυτοπαράδοση", "6.2": "Ιδιοχρησιμοποίηση",
  "7.1": "Συμβόλαιο - Έσοδο", "8.1": "Ενοίκια - Έσοδο", "11.1": "ΑΛΠ", "11.2": "ΑΠΥ", "13.1": "Έξοδα Λιανικής", "14.1": "Τιμολόγιο Αγοράς",
};
const isCredit = (t) => t && t.startsWith("5.");
const typeLabel = (t) => INV_TYPES[t] ?? (t ? `Τύπος ${t}` : "—");

function useHash() {
  const [hash, setHash] = useState(location.hash || "#/");
  useEffect(() => {
    const f = () => { setHash(location.hash || "#/"); window.scrollTo(0, 0); };
    addEventListener("hashchange", f);
    return () => removeEventListener("hashchange", f);
  }, []);
  return hash;
}

let toastTimer;
function toast(msg) {
  let el = document.querySelector(".toast");
  if (!el) { el = document.createElement("div"); el.className = "toast"; document.body.appendChild(el); }
  el.textContent = msg; el.style.display = "block";
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.style.display = "none"; }, 3200);
}

function useLoad(fn, deps) {
  const [state, set] = useState({ loading: true, data: null, error: null });
  const reload = useCallback(() => {
    set((s) => ({ ...s, loading: true }));
    fn().then((data) => set({ loading: false, data, error: null })).catch((e) => set({ loading: false, data: null, error: e.message ?? String(e) }));
  }, deps);
  useEffect(() => { reload(); }, [reload]);
  return { ...state, reload };
}

async function q(p) { const { data, error } = await p; if (error) throw error; return data; }
/** Φέρνει όλες τις γραμμές (ο server δίνει έως 1000 ανά αίτημα). build() πρέπει να φτιάχνει νέο query κάθε φορά. */
async function fetchAll(build, page = 1000) {
  const out = [];
  for (let from = 0; ; from += page) {
    const rows = await q(build().range(from, from + page - 1));
    out.push(...rows);
    if (rows.length < page) break;
  }
  return out;
}
const INV_COLS = "id,mark,supplier_vat,supplier_name,branch_no,branch_source,series,aa,issue_date,inv_type,total_net,total_vat,total_gross,cancelled,seen,items_status,has_doc";

async function callSync(action = "sync", extra = {}) {
  const { data: { session } } = await sb.auth.getSession();
  const res = await fetch(`${SUPABASE_URL}/functions/v1/mydata-sync`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.access_token}`, apikey: SUPABASE_KEY },
    body: JSON.stringify({ action, ...extra }),
  });
  return res.json();
}

/* ---------- shared data ---------- */
async function loadMeta() {
  const access = await q(sb.rpc("my_access"));
  const [branches, suppliers, unread, unassigned] = await Promise.all([
    q(sb.from("branches").select("*").order("branch_no")),
    q(sb.from("suppliers").select("vat,name,default_branch_no")),
    sb.from("notifications").select("id", { count: "exact", head: true }).is("read_at", null),
    sb.from("v_invoices").select("id", { count: "exact", head: true }).is("branch_no", null).eq("cancelled", false),
  ]);
  return {
    branches, branchMap: Object.fromEntries(branches.map((b) => [b.branch_no, b.name])),
    supMap: Object.fromEntries(suppliers.map((s) => [s.vat, s])),
    unread: unread.count ?? 0,
    unassigned: unassigned.count ?? 0,
    access, role: access?.role, prices: !!access?.prices,
  };
}

/* ---------- components ---------- */
function Status({ inv }) {
  if (inv.cancelled) return html`<span class="pill bad">Ακυρωμένο</span>`;
  if (isCredit(inv.inv_type)) return html`<span class="pill warn">Πιστωτικό</span>`;
  if (!inv.seen) return html`<span class="pill">Νέο</span>`;
  return null;
}

function ItemsPill({ s }) {
  if (s === "ok") return html`<span class="pill good">Με είδη</span>`;
  if (s === "pending") return html`<span class="pill warn">Αναμονή ειδών</span>`;
  if (s === "error") return html`<span class="pill bad">Χωρίς είδη</span>`;
  return html`<span class="pill" title="Το τιμολόγιο δεν εκδόθηκε μέσω παρόχου">Μόνο ποσά</span>`;
}

function Change({ a, b, upIsGood = false }) {
  const p = pct(a, b);
  if (p === null) return html`<span class="muted">—</span>`;
  if (Math.abs(p) < 0.05) return html`<span class="muted">0%</span>`;
  const bad = upIsGood ? p < 0 : p > 0; // τιμές αγοράς: η αύξηση είναι κακή · τζίρος: η μείωση είναι κακή
  return html`<span class=${bad ? "up" : "down"}>${p > 0 ? "▲" : "▼"} ${Math.abs(p).toFixed(1)}%</span>`;
}

const PALETTE = ["#1f3a34", "#c98a3d", "#4f7cac", "#a0526b", "#6a8f3c", "#7a5ea8", "#3f8f8a", "#b35c2e"];

function PriceChart({ points, branchMap }) {
  if (!points.length) return html`<div class="empty">Δεν υπάρχουν τιμές ακόμη.</div>`;
  const W = 720, H = 240, P = { l: 56, r: 14, t: 14, b: 30 };
  const xs = points.map((p) => new Date(p.issue_date).getTime());
  const ys = points.map((p) => Number(p.unit_price));
  let x0 = Math.min(...xs), x1 = Math.max(...xs); if (x0 === x1) { x0 -= 864e5 * 15; x1 += 864e5 * 15; }
  let y0 = Math.min(...ys), y1 = Math.max(...ys); const pad = (y1 - y0) * 0.15 || y1 * 0.1 || 1; y0 = Math.max(0, y0 - pad); y1 += pad;
  const X = (t) => P.l + ((t - x0) / (x1 - x0)) * (W - P.l - P.r);
  const Y = (v) => H - P.b - ((v - y0) / (y1 - y0)) * (H - P.t - P.b);
  const branches = [...new Set(points.map((p) => p.branch_no))];
  const color = (b) => PALETTE[branches.indexOf(b) % PALETTE.length];
  const sorted = [...points].sort((a, b) => a.issue_date.localeCompare(b.issue_date));
  const path = sorted.map((p, i) => `${i ? "L" : "M"}${X(new Date(p.issue_date).getTime()).toFixed(1)},${Y(Number(p.unit_price)).toFixed(1)}`).join(" ");
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => y0 + (y1 - y0) * f);
  const xt = [x0, (x0 + x1) / 2, x1];
  return html`<div class="chart">
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Ιστορικό τιμής">
      ${ticks.map((v) => html`<g><line class="axis" x1=${P.l} x2=${W - P.r} y1=${Y(v)} y2=${Y(v)} /><text x=${P.l - 8} y=${Y(v) + 4} text-anchor="end">${eur(v)}</text></g>`)}
      ${xt.map((t, i) => html`<text x=${X(t)} y=${H - 8} text-anchor=${i === 0 ? "start" : i === 2 ? "end" : "middle"}>${dt(new Date(t).toISOString().slice(0, 10))}</text>`)}
      <path d=${path} fill="none" stroke="#9fb3aa" stroke-width="2" />
      ${sorted.map((p) => html`<circle cx=${X(new Date(p.issue_date).getTime())} cy=${Y(Number(p.unit_price))} r="5" fill=${color(p.branch_no)} stroke="#fff" stroke-width="2"><title>${dt(p.issue_date)} · ${branchMap[p.branch_no] ?? "Χωρίς κατάστημα"} · ${price(p.unit_price)}</title></circle>`)}
    </svg>
    ${branches.length > 1 && html`<div class="legend">${branches.map((b) => html`<span><i style=${{ background: color(b) }}></i>${branchMap[b] ?? "Χωρίς κατάστημα"}</span>`)}</div>`}
  </div>`;
}

function InvoiceTable({ rows: all, meta, showSupplier = true }) {
  const [shown, setShown] = useState(200);
  if (!all.length) return html`<div class="empty">Δεν βρέθηκαν τιμολόγια.</div>`;
  const rows = all.slice(0, shown);
  return html`<div class="scroll-x"><table class="tbl">
    <thead><tr><th>Ημ/νία</th>${showSupplier && html`<th>Προμηθευτής</th>`}<th class="hide-sm">Κατάστημα</th><th class="hide-sm">Παραστατικό</th>${meta.prices && html`<th class="num">Σύνολο</th>`}<th></th></tr></thead>
    <tbody>${rows.map((r) => html`<tr class="click" onClick=${() => (location.hash = `#/invoice/${r.id}`)}>
      <td class="mono">${dt(r.issue_date)}</td>
      ${showSupplier && html`<td><b>${r.supplier_name ?? supName(meta.supMap[r.supplier_vat], r.supplier_vat)}</b></td>`}
      <td class="hide-sm">${r.branch_no === null ? html`<span class="pill warn">Χωρίς κατάστημα</span>` : bname(meta, r.branch_no)}</td>
      <td class="hide-sm small">${r.series ?? ""} ${r.aa ?? ""} <span class="muted">· ${typeLabel(r.inv_type)}</span></td>
      ${meta.prices && html`<td class="num"><b>${eur(r.total_gross)}</b></td>`}
      <td class="right" style="white-space:nowrap">${r.has_doc && html`<span title="Υπάρχει εμπορική εικόνα">📎</span> `}<${Status} inv=${r} /></td>
    </tr>`)}</tbody></table>
    ${all.length > shown && html`<div class="row" style="justify-content:center;margin-top:12px"><span class="small muted">Εμφανίζονται ${shown} από ${all.length}</span>
      <button class="btn sm ghost" onClick=${() => setShown(shown + 500)}>Δείξε περισσότερα</button><button class="btn sm ghost" onClick=${() => setShown(all.length)}>Όλα</button></div>`}</div>`;
}

/* ---------- pages ---------- */
function Dashboard({ meta, refreshMeta }) {
  const [syncing, setSyncing] = useState(false);
  const d = useLoad(async () => {
    const ms = monthStart();
    const [month, latest, state, notifs, creds] = await Promise.all([
      fetchAll(() => sb.from("v_invoices").select("branch_no,total_gross,inv_type").eq("cancelled", false).gte("issue_date", ms).order("id")),
      q(sb.from("v_invoices").select(INV_COLS).order("issue_date", { ascending: false }).order("id", { ascending: false }).limit(8)),
      q(sb.from("sync_state").select("*").single()),
      q(sb.from("notifications").select("*").order("created_at", { ascending: false }).limit(6)),
      q(sb.rpc("mydata_credentials_status")),
    ]);
    return { month, latest, state, notifs, creds };
  }, []);

  async function syncNow() {
    setSyncing(true);
    const r = await callSync("sync").catch((e) => ({ ok: false, error: e.message }));
    setSyncing(false);
    if (r.ok) toast(r.new_invoices ? `${r.new_invoices} νέα τιμολόγια` : "Δεν υπάρχουν νέα τιμολόγια");
    else toast("Σφάλμα: " + (r.error === "missing_credentials" ? "λείπουν οι κωδικοί myDATA" : r.error));
    d.reload(); refreshMeta();
  }

  if (d.loading && !d.data) return html`<div class="muted">Φόρτωση…</div>`;
  if (d.error) return html`<div class="notice err">${d.error}</div>`;
  const { month, latest, state, notifs, creds } = d.data;
  const sign = (r) => (isCredit(r.inv_type) ? -1 : 1) * Number(r.total_gross ?? 0);
  const total = month.reduce((a, r) => a + sign(r), 0);
  const byBranch = {};
  month.forEach((r) => { const k = r.branch_no ?? "none"; byBranch[k] = (byBranch[k] ?? 0) + sign(r); });

  return html`<div class="stack">
    <div class="head">
      <div><h1>Αρχική</h1><p class="sub">${meta.prices ? "Αγορές μήνα και τελευταία τιμολόγια από όλα τα καταστήματα" : "Κατάσταση συγχρονισμού και τελευταία τιμολόγια"}</p></div>
      <button class="btn" disabled=${syncing} onClick=${syncNow}>${syncing ? "Συγχρονισμός…" : "↻ Συγχρονισμός τώρα"}</button>
    </div>
    ${!creds?.configured && html`<div class="notice">Δεν έχουν οριστεί ακόμα οι κωδικοί myDATA. <a href="#/settings"><b>Πήγαινε στις Ρυθμίσεις</b></a> για να τους βάλεις.</div>`}
    ${meta.unassigned > 0 && html`<div class="notice"><b>${meta.unassigned} τιμολόγια χωρίς κατάστημα.</b> <a href="#/assign"><b>Αντιστοίχισέ τα →</b></a></div>`}
    ${state.last_error && creds?.configured && html`<div class="notice err"><b>Τελευταίο σφάλμα συγχρονισμού:</b> ${state.last_error}</div>`}
    <div class="grid g4">
      ${meta.prices && html`<div class="card stat"><div class="lbl">Αγορές μήνα</div><div class="val">${eur(total, 0)}</div></div>`}
      <div class="card stat"><div class="lbl">Τιμολόγια μήνα</div><div class="val">${month.length}</div></div>
      ${meta.prices && html`<div class="card stat"><div class="lbl">Ειδοποιήσεις</div><div class="val">${meta.unread}</div></div>`}
      <div class="card stat"><div class="lbl">Τελ. έλεγχος</div><div class="val" style="font-size:17px;padding-top:6px">${dtt(state.last_run_at)}</div></div>
    </div>
    ${meta.prices && html`<div class="grid g2">
      <div class="card"><h2>Αγορές μήνα ανά κατάστημα</h2>
        ${Object.keys(byBranch).length ? html`<div class="list">${Object.entries(byBranch).sort((a, b) => b[1] - a[1]).map(([b, v]) => html`
          <a href=${`#/invoices?branch=${b}`}><div class="grow"><div class="t">${bname(meta, b)}</div></div><b class="mono">${eur(v)}</b></a>`)}</div>`
          : html`<div class="empty">Καμία αγορά αυτόν τον μήνα.</div>`}
      </div>
      <div class="card"><div class="spread"><h2>Ειδοποιήσεις</h2><a class="small muted" href="#/notifications">Όλες →</a></div>
        ${notifs.length ? html`<div class="list">${notifs.map((n) => html`<a href=${n.invoice_id ? `#/invoice/${n.invoice_id}` : "#/notifications"}>
          <span class=${"dot" + (n.read_at ? " off" : "")}></span>
          <div class="grow"><div class="t">${n.title}</div><div class="small muted" style="white-space:pre-line">${n.body}</div></div>
          <span class="small muted">${dtt(n.created_at)}</span></a>`)}</div>` : html`<div class="empty">Καμία ειδοποίηση.</div>`}
      </div>
    </div>`}
    <div class="card"><div class="spread"><h2>Τελευταία τιμολόγια</h2><a class="small muted" href="#/invoices">Όλα →</a></div>
      <${InvoiceTable} rows=${latest} meta=${meta} /></div>
  </div>`;
}

function Invoices({ meta, params }) {
  const [f, setF] = useState({ branch: params.get("branch") ?? "", supplier: params.get("supplier") ?? "", from: "", to: "", text: "", no: params.get("no") ?? "", amt: "", doc: params.get("doc") ?? "" });
  const d = useLoad(async () => {
    return fetchAll(() => {
      let qq = sb.from("v_invoices").select(INV_COLS).order("issue_date", { ascending: false }).order("id", { ascending: false });
      if (f.branch === "none") qq = qq.is("branch_no", null); else if (f.branch !== "") qq = qq.eq("branch_no", Number(f.branch));
      if (f.supplier) qq = qq.eq("supplier_vat", f.supplier);
      if (f.from) qq = qq.gte("issue_date", f.from);
      if (f.to) qq = qq.lte("issue_date", f.to);
      if (f.doc === "no") qq = qq.eq("has_doc", false); else if (f.doc === "yes") qq = qq.eq("has_doc", true);
      return qq;
    });
  }, [f.branch, f.supplier, f.from, f.to, f.doc]);
  const rows = useMemo(() => {
    const t = normText(f.text);
    if (!d.data) return [];
    return d.data.filter((r) => matchesNo(r, f.no) &&
      (!t || normText(`${r.series ?? ""} ${r.aa ?? ""} ${r.mark} ${r.supplier_vat} ${r.supplier_name ?? ""} ${supName(meta.supMap[r.supplier_vat], r.supplier_vat)}`).includes(t)));
  }, [d.data, f.text, f.no]);
  // αναζήτηση με ποσό: τα πιο κοντινά (σύνολο ή καθαρή αξία) πρώτα
  const amt = parseAmount(f.amt);
  const shown = useMemo(() => {
    if (amt == null) return rows;
    const dist = (r) => Math.min(...[r.total_gross, r.total_net].filter((x) => x != null).map((x) => Math.abs(Math.abs(Number(x)) - amt)), Infinity);
    return rows.map((r) => [dist(r), r]).filter(([x]) => x < Infinity).sort((a, b) => a[0] - b[0]).slice(0, 50).map(([, r]) => r);
  }, [rows, amt]);
  const sum = rows.filter((r) => !r.cancelled).reduce((a, r) => a + (isCredit(r.inv_type) ? -1 : 1) * Number(r.total_gross ?? 0), 0);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const sups = Object.values(meta.supMap).sort((a, b) => supName(a).localeCompare(supName(b), "el"));

  return html`<div>
    <div class="head"><div><h1>Τιμολόγια</h1><p class="sub">${amt != null ? `Τα ${shown.length} πιο κοντινά στο ${eur(amt)}, από το πιο κοντινό` : `${rows.length} παραστατικά${meta.prices ? ` · σύνολο ${eur(sum)}` : ""}`}</p></div></div>
    <div class="filters">
      <select class="input" value=${f.branch} onChange=${set("branch")}><option value="">Όλα τα καταστήματα</option><option value="none">Χωρίς κατάστημα</option>${meta.branches.map((b) => html`<option value=${b.branch_no}>${b.name}</option>`)}</select>
      <select class="input" value=${f.doc} onChange=${set("doc")}><option value="">Με ή χωρίς εμπορική εικόνα</option><option value="no">Χωρίς εμπορική εικόνα</option><option value="yes">Με εμπορική εικόνα</option></select>
      <select class="input" value=${f.supplier} onChange=${set("supplier")}><option value="">Όλοι οι προμηθευτές</option>${sups.map((s) => html`<option value=${s.vat}>${supName(s)}</option>`)}</select>
      <input class="input" type="date" value=${f.from} onChange=${set("from")} title="Από" />
      <input class="input" type="date" value=${f.to} onChange=${set("to")} title="Έως" />
      <input class="input" inputmode="search" placeholder="Αριθμός τιμολογίου (π.χ. Α-1532 ή 1532) ή ΜΑΡΚ" value=${f.no} onInput=${set("no")} />
      <input class="input" placeholder="Προμηθευτής ή ΑΦΜ" value=${f.text} onInput=${set("text")} />
      ${meta.prices && html`<input class="input" inputmode="decimal" placeholder="Ποσό € (π.χ. 124,30)" value=${f.amt} onInput=${set("amt")} />`}
    </div>
    <div class="card">${d.loading && !d.data ? html`<div class="muted">Φόρτωση…</div>` : html`<${InvoiceTable} rows=${shown} meta=${meta} />`}</div>
  </div>`;
}

function InvoiceView({ id, meta, refreshMeta }) {
  const [busy, setBusy] = useState(false);
  const d = useLoad(async () => {
    const inv = await q(sb.from("v_invoices").select("*").eq("id", id).single());
    const lines = await q(sb.from("v_invoice_lines").select("*").eq("invoice_id", id).order("line_no"));
    const prodIds = lines.map((l) => l.product_id).filter(Boolean);
    const stats = prodIds.length && meta.prices ? await q(sb.from("product_stats").select("product_id,prev_price,last_price,avg_price").in("product_id", prodIds)) : [];
    if (!inv.seen) {
      await sb.from("invoices").update({ seen: true }).eq("id", id);
      if (meta.prices) await sb.from("notifications").update({ read_at: new Date().toISOString() }).eq("invoice_id", id).is("read_at", null);
      refreshMeta();
    }
    return { inv, lines, stats: Object.fromEntries(stats.map((s) => [s.product_id, s])) };
  }, [id]);

  if (d.loading && !d.data) return html`<div class="muted">Φόρτωση…</div>`;
  if (d.error) return html`<div class="notice err">${d.error}</div>`;
  const { inv, lines, stats } = d.data;
  const sup = meta.supMap[inv.supplier_vat];

  async function retry() {
    setBusy(true);
    const r = await callSync("retry_items", { invoice_id: inv.id }).catch((e) => ({ error: e.message }));
    setBusy(false);
    toast(r.items_ok ? "Τα είδη κατέβηκαν" : "Δεν ήταν δυνατή η λήψη ειδών");
    d.reload();
  }

  return html`<div class="stack">
    <a class="back" href="javascript:history.back()">← Πίσω</a>
    <div class="head">
      <div><h1>${supName(sup, inv.supplier_vat)}</h1>
        <p class="sub">${typeLabel(inv.inv_type)} · ${inv.series ?? ""} ${inv.aa ?? ""} · ${dt(inv.issue_date)}</p></div>
      <div class="row">
        ${inv.download_url && html`<a class="btn" href=${inv.download_url} target="_blank" rel="noopener">⬇ Εμπορική μορφή</a>`}
        ${inv.qr_url && html`<a class="btn ghost" href=${inv.qr_url} target="_blank" rel="noopener">Προβολή ΑΑΔΕ</a>`}
        ${["owner", "technician"].includes(meta.role) && html`<a class="btn ghost" href=${`#/supplier/${inv.supplier_vat}`}>Καρτέλα προμηθευτή</a>`}
      </div>
    </div>
    <div class="grid g4">
      ${meta.prices && html`<div class="card stat"><div class="lbl">Καθαρή αξία</div><div class="val">${eur(inv.total_net)}</div></div>
      <div class="card stat"><div class="lbl">ΦΠΑ</div><div class="val">${eur(inv.total_vat)}</div></div>
      <div class="card stat"><div class="lbl">Σύνολο</div><div class="val">${eur(inv.total_gross)}</div></div>`}
      <div class="card stat"><div class="lbl">Κατάστημα</div><div class="val" style="font-size:17px;padding-top:6px">${bname(meta, inv.branch_no)}</div></div>
      <div class="card stat"><div class="lbl">ΜΑΡΚ</div><div class="val mono" style="font-size:15px;padding-top:8px;word-break:break-all">${inv.mark}</div></div>
    </div>
    ${inv.cancelled && html`<div class="notice err">Το παραστατικό έχει ακυρωθεί στο myDATA.</div>`}
    <${DocsCard} inv=${inv} meta=${meta} onChange=${() => d.reload()} />
    ${["owner", "technician"].includes(meta.role) && html`<${BranchPicker} inv=${inv} meta=${meta} onDone=${() => { d.reload(); refreshMeta(); }} />`}
    <div class="card">
      <div class="spread"><h2>Είδη</h2><div class="row"><${ItemsPill} s=${inv.items_status} />
        ${(inv.items_status === "error" || inv.items_status === "pending") && inv.download_url && html`<button class="btn sm ghost" disabled=${busy} onClick=${retry}>${busy ? "…" : "Ξαναδοκίμασε"}</button>`}</div></div>
      ${inv.items_status === "unavailable" && meta.prices && html`<p class="small muted">Αυτό το τιμολόγιο δεν εκδόθηκε μέσω παρόχου ηλεκτρονικής τιμολόγησης, οπότε το myDATA δίνει μόνο ποσά ανά γραμμή, χωρίς περιγραφή είδους.</p>`}
      ${inv.items_error && html`<p class="small muted">Τελευταίο σφάλμα λήψης: ${inv.items_error}</p>`}
      <div class="scroll-x"><table class="tbl">
        <thead><tr><th>#</th><th>Είδος</th><th class="num">Ποσότητα</th>${meta.prices && html`<th class="num">Τιμή μον.</th><th class="num hide-sm">Προηγ. τιμή</th><th class="num">Αξία</th>`}</tr></thead>
        <tbody>${lines.map((l) => {
          const s = l.product_id ? stats[l.product_id] : null;
          const prev = s && Number(s.last_price) === Number(l.unit_price) ? s.prev_price : s?.last_price;
          return html`<tr class=${l.product_id && meta.role === "owner" ? "click" : ""} onClick=${() => l.product_id && meta.role === "owner" && (location.hash = `#/product/${l.product_id}`)}>
            <td class="muted">${l.line_no}</td>
            <td>${l.description ? html`<b>${l.description}</b>` : html`<span class="muted">Γραμμή χωρίς περιγραφή</span>`}${l.item_code && html`<div class="small muted">Κωδ. ${l.item_code}</div>`}</td>
            <td class="num">${qty(l.quantity)} ${l.unit ?? ""}</td>
            ${meta.prices && html`<td class="num"><b>${price(l.unit_price)}</b></td>
            <td class="num hide-sm">${prev ? html`${price(prev)} <${Change} a=${l.unit_price} b=${prev} />` : html`<span class="muted">—</span>`}</td>
            <td class="num">${eur(l.net_value)}</td>`}</tr>`;
        })}</tbody></table></div>
    </div>
  </div>`;
}

/* ---------- Εμπορική εικόνα τιμολογίου ---------- */
async function compressImage(file) {
  if (!file.type.startsWith("image/") || file.type === "image/heic") return file;
  try {
    const bmp = await createImageBitmap(file);
    const max = 2200, k = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (k === 1 && file.size < 1.5e6) return file;
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.82));
    return blob ? new File([blob], "photo.jpg", { type: "image/jpeg" }) : file;
  } catch { return file; }
}

async function uploadDoc({ file, invoiceId, branchNo, email, note }) {
  const f = await compressImage(file);
  const ext = f.type === "application/pdf" ? "pdf" : f.type === "image/png" ? "png" : f.type === "image/heic" ? "heic" : "jpg";
  const path = `${branchNo ?? "x"}/${invoiceId ?? "unmatched"}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const up = await sb.storage.from("invoice-docs").upload(path, f, { contentType: f.type || "image/jpeg", upsert: false });
  if (up.error) throw up.error;
  const { error } = await sb.from("invoice_documents").insert({ invoice_id: invoiceId ?? null, branch_no: branchNo, storage_path: path, mime: f.type, size_bytes: f.size, uploaded_by: email, note: note || null });
  if (error) { await sb.storage.from("invoice-docs").remove([path]); throw error; }
}

function CaptureButton({ label = "📷 Φωτογράφιση", onFile, busy, small, accept = "image/*" }) {
  return html`<label class=${"btn" + (small ? " sm" : "")} style=${busy ? "opacity:.6;pointer-events:none" : "cursor:pointer"}>
    ${busy ? "Ανέβασμα…" : label}
    <input type="file" accept=${accept} capture=${accept === "image/*" ? "environment" : undefined} style="display:none"
      onChange=${(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onFile(f); }} />
  </label>`;
}

function DocsCard({ inv, meta, onChange }) {
  const [busy, setBusy] = useState(false);
  const d = useLoad(async () => {
    const docs = await q(sb.from("invoice_documents").select("*").eq("invoice_id", inv.id).order("created_at"));
    const urls = docs.length ? (await sb.storage.from("invoice-docs").createSignedUrls(docs.map((x) => x.storage_path), 3600)).data ?? [] : [];
    return docs.map((x, i) => ({ ...x, url: urls[i]?.signedUrl }));
  }, [inv.id]);
  async function onFile(file) {
    setBusy(true);
    try { await uploadDoc({ file, invoiceId: inv.id, branchNo: inv.branch_no, email: meta.access.email }); toast("Η εμπορική εικόνα αποθηκεύτηκε"); d.reload(); onChange?.(); }
    catch (e) { toast("Σφάλμα: " + (e.message ?? e)); }
    setBusy(false);
  }
  async function del(x) {
    if (!window.confirm("Διαγραφή αυτού του αρχείου;")) return;
    await sb.storage.from("invoice-docs").remove([x.storage_path]);
    await sb.from("invoice_documents").delete().eq("id", x.id);
    d.reload(); onChange?.();
  }
  const docs = d.data ?? [];
  return html`<div class=${"card" + (!docs.length ? " warnbox" : "")}>
    <div class="spread"><h2 style="margin:0">Εμπορική εικόνα</h2>
      <div class="row"><${CaptureButton} small onFile=${onFile} busy=${busy} />
        <${CaptureButton} small label="⬆ Αρχείο / PDF" accept="image/*,application/pdf" onFile=${onFile} busy=${busy} />
        ${inv.download_url && html`<a class="btn sm ghost" href=${inv.download_url} target="_blank" rel="noopener">⬇ Εμπορική μορφή παρόχου</a>`}</div></div>
    ${!docs.length ? html`<p class="small muted" style="margin-bottom:0">${inv.download_url ? "Η εμπορική μορφή είναι διαθέσιμη από τον πάροχο (κουμπί «Εμπορική μορφή παρόχου»). Μπορείς επίσης να ανεβάσεις φωτογραφία του χαρτιού." : "Δεν έχει ανέβει ακόμα η εμπορική μορφή του τιμολογίου."}</p>` : html`
      <div class="docs">${docs.map((x) => html`<div class="doc">
        ${x.mime === "application/pdf" ? html`<a class="pdfthumb" href=${x.url} target="_blank" rel="noopener">📄 PDF</a>`
          : html`<a href=${x.url} target="_blank" rel="noopener"><img src=${x.url} alt="Εμπορική εικόνα" loading="lazy" /></a>`}
        <div class="small muted">${dtt(x.created_at)} · ${x.uploaded_by ?? ""}</div>
        <div class="row"><a class="btn sm ghost" href=${x.url} download target="_blank" rel="noopener">⬇ Λήψη</a>
        ${["owner", "accounting"].includes(meta.role) && html`<button class="btn sm ghost" onClick=${() => del(x)}>Διαγραφή</button>`}</div>
      </div>`)}</div>`}
  </div>`;
}

function Capture({ meta }) {
  const isEmp = meta.role === "employee";
  const [branch, setBranch] = useState(isEmp ? String(meta.access.branch_no) : "");
  const [busyId, setBusyId] = useState(null);
  const [days, setDays] = useState(30);
  const [no, setNo] = useState("");
  const since = isoDate(new Date(Date.now() - days * 864e5));
  const d = useLoad(() => fetchAll(() => {
    let qq = sb.from("v_invoices").select("id,supplier_vat,supplier_name,branch_no,series,aa,issue_date,inv_type,has_doc,cancelled,download_url")
      .gte("issue_date", since).eq("cancelled", false).order("has_doc").order("issue_date", { ascending: false }).order("id", { ascending: false });
    if (branch !== "") qq = qq.eq("branch_no", Number(branch));
    return qq;
  }), [branch, days]);
  const rows = (d.data ?? []).filter((r) => matchesNo(r, no));
  const missing = rows.filter((r) => !r.has_doc).length;
  async function onFile(inv, file) {
    setBusyId(inv?.id ?? "new");
    try {
      await uploadDoc({ file, invoiceId: inv?.id ?? null, branchNo: inv ? inv.branch_no : (branch === "" ? null : Number(branch)), email: meta.access.email,
        note: inv ? null : "Χωρίς αντιστοίχιση σε τιμολόγιο" });
      toast("Αποθηκεύτηκε ✓"); d.reload();
    } catch (e) { toast("Σφάλμα: " + (e.message ?? e)); }
    setBusyId(null);
  }
  return html`<div>
    <div class="head"><div><h1>Εμπορική μορφή τιμολογίων</h1>
      <p class="sub">${isEmp ? bname(meta, meta.access.branch_no) + " · " : ""}${missing} τιμολόγια χωρίς εμπορική εικόνα τις τελευταίες ${days} ημέρες. Πάτα 📷 για φωτογραφία του χαρτιού ή ⬇ για λήψη της εμπορικής μορφής από τον πάροχο.</p></div></div>
    <div class="filters">
      ${!isEmp && html`<select class="input" value=${branch} onChange=${(e) => setBranch(e.target.value)}><option value="">Όλα τα καταστήματα</option>${meta.branches.map((b) => html`<option value=${b.branch_no}>${b.name}</option>`)}</select>`}
      <input class="input" inputmode="search" placeholder="Αριθμός τιμολογίου" value=${no} onInput=${(e) => setNo(e.target.value)} />
      <select class="input" style="flex:0 1 180px" value=${days} onChange=${(e) => setDays(Number(e.target.value))}><option value="7">7 ημέρες</option><option value="30">30 ημέρες</option><option value="90">90 ημέρες</option><option value="365">1 έτος</option></select>
    </div>
    <div class="card">${d.loading && !d.data ? html`<div class="muted">Φόρτωση…</div>` : !rows.length ? html`<div class="empty">Δεν υπάρχουν τιμολόγια στο διάστημα.</div>` : html`
      <div class="list">${rows.map((r) => html`<div style="gap:10px">
        <span style="font-size:22px">${r.has_doc ? "✅" : "📄"}</span>
        <div class="grow"><div class="t">${r.supplier_name ?? `ΑΦΜ ${r.supplier_vat}`}</div>
          <div class="small muted">${dt(r.issue_date)} · ${r.series ?? ""} ${r.aa ?? ""}${!isEmp ? ` · ${bname(meta, r.branch_no)}` : ""}</div></div>
        <div class="row" style="gap:6px;flex-wrap:nowrap">
          ${r.download_url && html`<a class="btn sm ghost" href=${r.download_url} target="_blank" rel="noopener" title="Εμπορική μορφή παρόχου">⬇</a>`}
          ${r.has_doc ? html`<a class="btn sm ghost" href=${`#/invoice/${r.id}`}>Προβολή</a>` : html`<${CaptureButton} small label="📷" busy=${busyId === r.id} onFile=${(f) => onFile(r, f)} />`}
        </div>
      </div>`)}</div>`}
    </div>
    <div class="card" style="margin-top:14px"><h2>Τιμολόγιο που δεν εμφανίζεται ακόμα;</h2>
      <p class="small muted">Αν ο προμηθευτής δεν το έχει περάσει ακόμα στο myDATA, φωτογράφισέ το εδώ και θα αντιστοιχιστεί αργότερα από το λογιστήριο.</p>
      ${isEmp || branch !== "" ? html`<${CaptureButton} label="📷 Φωτογραφία χωρίς τιμολόγιο" busy=${busyId === "new"} onFile=${(f) => onFile(null, f)} />` : html`<p class="small">Διάλεξε πρώτα κατάστημα.</p>`}
    </div>
  </div>`;
}

function BranchPicker({ inv, meta, onDone }) {
  const [b, setB] = useState(inv.branch_no === null ? "" : String(inv.branch_no));
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const sup = meta.supMap[inv.supplier_vat];
  async function save() {
    setBusy(true);
    const { data, error } = await sb.rpc("set_invoice_branch", { p_invoice: inv.id, p_branch: b === "" ? null : Number(b), p_remember: remember });
    setBusy(false);
    if (error) return toast(error.message);
    toast(remember && data ? `Αποθηκεύτηκε · ενημερώθηκαν άλλα ${data} τιμολόγια του προμηθευτή` : "Αποθηκεύτηκε");
    onDone();
  }
  const changed = (b === "" ? null : Number(b)) !== inv.branch_no;
  return html`<div class=${"card" + (inv.branch_no === null ? " warnbox" : "")}>
    <div class="spread"><h2 style="margin:0">Κατάστημα</h2><span class="small muted">${SRC_LABEL[inv.branch_source] ?? ""}</span></div>
    <div class="row" style="margin-top:10px">
      <select class="input" style="flex:1 1 220px" value=${b} onChange=${(e) => setB(e.target.value)}>
        <option value="">— Χωρίς κατάστημα —</option>
        ${meta.branches.map((x) => html`<option value=${x.branch_no}>${x.name}</option>`)}
      </select>
      <label class="row small" style="gap:6px;cursor:pointer"><input type="checkbox" checked=${remember} onChange=${(e) => setRemember(e.target.checked)} />
        Πάντα για ${sup?.name ?? "αυτόν τον προμηθευτή"}</label>
      <button class="btn" disabled=${busy || (!changed && !remember)} onClick=${save}>${busy ? "…" : "Αποθήκευση"}</button>
    </div>
  </div>`;
}

function Assign({ meta, refreshMeta }) {
  const [pick, setPick] = useState({});
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const d = useLoad(() => q(sb.from("supplier_stats").select("*").order("total_gross", { ascending: false, nullsFirst: false })), []);
  const rows = (d.data ?? []).filter((s) => showAll || s.unassigned > 0 || s.in_central > 0);
  async function save() {
    const entries = Object.entries(pick).filter(([, v]) => v !== "");
    if (!entries.length) return toast("Δεν διάλεξες κατάστημα");
    setBusy(true);
    for (const [vat, b] of entries) {
      const { error } = await sb.from("suppliers").update({ default_branch_no: b === "clear" ? null : Number(b) }).eq("vat", vat);
      if (error) { setBusy(false); return toast(error.message); }
    }
    const { data: n, error } = await sb.rpc("reassign_branches");
    setBusy(false);
    if (error) return toast(error.message);
    toast(`Ενημερώθηκαν ${n ?? 0} τιμολόγια`);
    setPick({}); d.reload(); refreshMeta();
  }
  return html`<div>
    <div class="head"><div><h1>Αντιστοίχιση καταστημάτων</h1>
      <p class="sub">Τα τιμολόγια που δεν δηλώνουν κατάστημα πηγαίνουν στο κεντρικό. Αν κάποιος προμηθευτής πάει σε άλλο κατάστημα, διάλεξέ το εδώ και πάτα Αποθήκευση: ισχύει για όλα τα τιμολόγιά του, παλιά και νέα. Για εξαιρέσεις, άλλαξε το κατάστημα μέσα στο τιμολόγιο.</p></div>
      <div class="row"><label class="row small" style="gap:6px"><input type="checkbox" checked=${showAll} onChange=${(e) => setShowAll(e.target.checked)} />Όλοι οι προμηθευτές</label>
      <button class="btn" disabled=${busy} onClick=${save}>${busy ? "Αποθήκευση…" : `Αποθήκευση${Object.values(pick).filter((v) => v !== "").length ? ` (${Object.values(pick).filter((v) => v !== "").length})` : ""}`}</button></div></div>
    <div class="card">${!rows.length ? html`<div class="empty">${d.loading ? "Φόρτωση…" : "Όλα τα τιμολόγια έχουν αναγνωρισμένο κατάστημα 🎉"}</div>` : html`
      <div class="scroll-x"><table class="tbl"><thead><tr><th>Προμηθευτής</th><th class="num">Στο κεντρικό</th>${meta.prices && html`<th class="num hide-sm">Σύνολο</th>`}<th>Κατάστημα</th></tr></thead>
      <tbody>${rows.map((s) => html`<tr>
        <td><a href=${`#/supplier/${s.vat}`}><b>${supName(s)}</b></a><div class="small muted">${s.vat}${s.city ? ` · ${s.city}` : ""}</div></td>
        <td class="num">${s.unassigned > 0 ? html`<span class="pill warn">${s.unassigned} χωρίς</span>` : s.in_central > 0 ? s.in_central : "—"}</td>
        ${meta.prices && html`<td class="num hide-sm">${eur(s.total_gross ?? 0, 0)}</td>`}
        <td><select class="input" value=${pick[s.vat] ?? (s.default_branch_no ?? "")} onChange=${(e) => setPick({ ...pick, [s.vat]: e.target.value })}>
          <option value="">${s.default_branch_no !== null && s.default_branch_no !== undefined ? "" : "— Διάλεξε —"}</option>
          ${meta.branches.map((b) => html`<option value=${b.branch_no}>${b.name}</option>`)}
          ${s.default_branch_no !== null && s.default_branch_no !== undefined && html`<option value="clear">✕ Χωρίς προεπιλογή</option>`}
        </select></td></tr>`)}</tbody></table></div>`}
    </div></div>`;
}

function Suppliers({ meta }) {
  const [t, setT] = useState("");
  const [sort, setSortS] = useState(() => { try { return localStorage.getItem("supSort2") || "last:desc"; } catch { return "last:desc"; } });
  const setSort = (v) => { setSortS(v); try { localStorage.setItem("supSort2", v); } catch {} };
  const d = useLoad(() => q(sb.from("supplier_stats").select("*").order("last_invoice", { ascending: false, nullsFirst: false })), []);
  const PRICE_KEYS = ["month", "total", "balance"];
  const COLS = { name: "Προμηθευτής", branch: "Κατάστημα", invoices: "Τιμολόγια", month: "Μήνας", total: "Σύνολο", balance: "Υπόλοιπο", last: "Τελευταίο τιμολόγιο" };
  const val = {
    name: (r) => supName(r), branch: (r) => (r.default_branch_no != null ? bname(meta, r.default_branch_no) : r.unassigned > 0 ? "~" : "~~"),
    invoices: (r) => Number(r.invoices ?? 0), month: (r) => Number(r.month_gross ?? 0), total: (r) => Number(r.invoiced ?? r.total_gross ?? 0),
    balance: (r) => Number(r.balance ?? 0), last: (r) => r.last_invoice ?? "",
  };
  let [sk, dir] = sort.split(":");
  if (!val[sk] || (!meta.prices && PRICE_KEYS.includes(sk))) { sk = "last"; dir = "desc"; }
  const textual = (k) => k === "name" || k === "branch";
  const cmp = (a, b) => { const x = val[sk](a), y = val[sk](b); const c = typeof x === "string" ? x.localeCompare(y, "el") : x - y; return dir === "asc" ? c : -c; };
  const rows = (d.data ?? []).filter((s) => normText(`${s.name ?? ""} ${s.legal_name ?? ""} ${s.vat}`).includes(normText(t)))
    .sort((a, b) => cmp(a, b) || String(b.last_invoice ?? "").localeCompare(String(a.last_invoice ?? "")));
  const click = (k) => setSort(sk === k ? `${k}:${dir === "asc" ? "desc" : "asc"}` : `${k}:${textual(k) ? "asc" : "desc"}`);
  const th = (k, label, cls = "") => html`<th class=${cls + " sortable"} onClick=${() => click(k)} style="cursor:pointer;user-select:none;white-space:nowrap">${label}${sk === k ? (dir === "asc" ? " ▲" : " ▼") : ""}</th>`;
  const dirLabel = (k, dd) => textual(k) ? (dd === "asc" ? "Α→Ω" : "Ω→Α") : k === "last" ? (dd === "desc" ? "πιο νέο πρώτα" : "πιο παλιό πρώτα") : (dd === "desc" ? "μεγαλύτερο πρώτα" : "μικρότερο πρώτα");
  const opts = Object.keys(COLS).filter((k) => meta.prices || !PRICE_KEYS.includes(k)).flatMap((k) => ["desc", "asc"].map((dd) => [`${k}:${dd}`, `${COLS[k]} (${dirLabel(k, dd)})`]));
  return html`<div>
    <div class="head"><div><h1>Προμηθευτές</h1><p class="sub">${rows.length} προμηθευτές · δημιουργούνται αυτόματα από τα τιμολόγια</p></div>
      ${meta.unassigned > 0 && html`<a class="btn ghost" href="#/assign">Αντιστοίχιση καταστημάτων</a>`}</div>
    <div class="filters"><input class="input" placeholder="Αναζήτηση ονόματος ή ΑΦΜ" value=${t} onInput=${(e) => setT(e.target.value)} />
      <select class="input" value=${`${sk}:${dir}`} onChange=${(e) => setSort(e.target.value)}>${opts.map(([k, l]) => html`<option value=${k}>Ταξινόμηση: ${l}</option>`)}</select></div>
    <div class="card">${!rows.length ? html`<div class="empty">${d.loading ? "Φόρτωση…" : "Δεν υπάρχουν προμηθευτές ακόμη."}</div>` : html`
      <div class="scroll-x"><table class="tbl"><thead><tr>${th("name", "Προμηθευτής")}${th("branch", "Κατάστημα", "hide-sm")}${th("invoices", "Τιμολόγια", "num")}${meta.prices && html`${th("month", "Μήνας", "num")}${th("total", "Σύνολο", "num hide-sm")}${th("balance", "Υπόλοιπο", "num")}`}${th("last", "Τελευταίο", "hide-sm")}</tr></thead>
      <tbody>${rows.map((s) => html`<tr class="click" onClick=${() => (location.hash = `#/supplier/${s.vat}`)}>
        <td><b>${supName(s)}</b> ${s.unseen > 0 && html`<span class="badge">${s.unseen}</span>`}<div class="small muted">${s.vat}${s.city ? ` · ${s.city}` : ""}</div></td>
        <td class="hide-sm small">${s.default_branch_no !== null && s.default_branch_no !== undefined ? bname(meta, s.default_branch_no) : s.unassigned > 0 ? html`<span class="pill warn">${s.unassigned} χωρίς</span>` : "—"}</td>
        <td class="num">${s.invoices}</td>${meta.prices && html`<td class="num">${eur(s.month_gross ?? 0)}</td>
        <td class="num hide-sm">${eur(s.invoiced ?? s.total_gross ?? 0)}</td>
        <td class="num"><b style=${Number(s.balance ?? 0) > 0.005 ? "color:#b4532a" : Number(s.balance ?? 0) < -0.005 ? "color:#2f7a4f" : ""}>${eur(s.balance ?? 0)}</b></td>`}<td class="hide-sm">${dt(s.last_invoice)}</td></tr>`)}</tbody></table></div>`}
    </div></div>`;
}

const SUP_FIELDS = [["name", "Επωνυμία (εμφάνιση)"], ["phone", "Τηλέφωνο"], ["email", "Email"], ["address", "Διεύθυνση"], ["city", "Πόλη"], ["postal_code", "Τ.Κ."], ["website", "Ιστοσελίδα"], ["notes", "Σημειώσεις"]];

function SupplierView({ vat, meta, refreshMeta }) {
  const [tab, setTab] = useState("invoices");
  const [editBal, setEditBal] = useState(false);
  const [edit, setEdit] = useState(null);
  const d = useLoad(async () => {
    const [s, invs, prods, pays] = await Promise.all([
      q(sb.from("suppliers").select("*").eq("vat", vat).single()),
      fetchAll(() => sb.from("v_invoices").select(INV_COLS).eq("supplier_vat", vat).order("issue_date", { ascending: false }).order("id", { ascending: false })),
      meta.prices ? fetchAll(() => sb.from("product_stats").select("*").eq("supplier_vat", vat).order("product_name").order("product_id")) : Promise.resolve([]),
      meta.prices ? q(sb.from("supplier_payments").select("*").eq("supplier_vat", vat).order("pay_date", { ascending: false }).order("id", { ascending: false })) : Promise.resolve([]),
    ]);
    return { s, invs, prods, pays: pays ?? [] };
  }, [vat]);
  if (d.loading && !d.data) return html`<div class="muted">Φόρτωση…</div>`;
  if (d.error) return html`<div class="notice err">${d.error}</div>`;
  const { s, invs, prods, pays } = d.data;
  const live = invs.filter((i) => !i.cancelled);
  const total = live.reduce((a, r) => a + (isCredit(r.inv_type) ? -1 : 1) * Number(r.total_gross ?? 0), 0);
  const year = new Date().getFullYear() + "";
  const totalYear = live.filter((r) => (r.issue_date ?? "").startsWith(year)).reduce((a, r) => a + (isCredit(r.inv_type) ? -1 : 1) * Number(r.total_gross ?? 0), 0);
  const paid = pays.reduce((a, p) => a + Number(p.amount), 0);
  const opening = Number(s.opening_balance ?? 0);
  const balance = opening + total - paid;
  const perBranch = {};
  live.forEach((r) => { const k = r.branch_no ?? "none"; perBranch[k] = (perBranch[k] ?? 0) + (isCredit(r.inv_type) ? -1 : 1) * Number(r.total_gross ?? 0); });

  async function save(e) {
    e.preventDefault();
    const patch = { ...edit, default_branch_no: edit.default_branch_no === "" ? null : Number(edit.default_branch_no) };
    if (patch.name !== s.name) patch.name_source = "manual";
    const { error } = await sb.from("suppliers").update(patch).eq("vat", vat);
    if (error) return toast(error.message);
    if (patch.default_branch_no !== s.default_branch_no) await sb.rpc("reassign_branches");
    setEdit(null); toast("Αποθηκεύτηκε"); d.reload(); refreshMeta();
  }
  const info = [
    ["Νομική επωνυμία", s.legal_name], ["Διακριτικός τίτλος", s.trade_name && s.trade_name !== s.legal_name ? s.trade_name : null],
    ["ΑΦΜ", s.vat], ["Διεύθυνση", [s.address, s.postal_code, s.city].filter(Boolean).join(", ")],
    ["Τηλέφωνο", s.phone], ["Email", s.email], ["Ιστοσελίδα", s.website],
    ["Πάροχος e-τιμολόγησης", s.einvoice_provider], ["Προεπιλεγμένο κατάστημα", s.default_branch_no !== null ? bname(meta, s.default_branch_no) : null],
  ].filter(([, v]) => v);

  return html`<div class="stack">
    <a class="back" href="#/suppliers">← Προμηθευτές</a>
    <div class="head">
      <div><h1>${supName(s)}</h1><p class="sub">ΑΦΜ ${s.vat}${s.city ? ` · ${s.city}` : ""}</p></div>
      <button class="btn ghost" onClick=${() => setEdit({ ...Object.fromEntries(SUP_FIELDS.map(([k]) => [k, s[k] ?? ""])), default_branch_no: s.default_branch_no ?? "" })}>✎ Επεξεργασία</button>
    </div>
    ${edit && html`<form class="card" onSubmit=${save}>
      <div class="grid g2">
        ${SUP_FIELDS.map(([k, label]) => html`<div class="field"><label class="f">${label}</label><input class="input" value=${edit[k]} onInput=${(e) => setEdit({ ...edit, [k]: e.target.value })} /></div>`)}
        <div class="field"><label class="f">Προεπιλεγμένο κατάστημα</label>
          <select class="input" value=${edit.default_branch_no} onChange=${(e) => setEdit({ ...edit, default_branch_no: e.target.value })}>
            <option value="">— Κανένα —</option>${meta.branches.map((b) => html`<option value=${b.branch_no}>${b.name}</option>`)}</select></div>
      </div>
      <div class="row"><button class="btn">Αποθήκευση</button><button type="button" class="btn ghost" onClick=${() => setEdit(null)}>Άκυρο</button></div>
    </form>`}
    ${s.notes && !edit && html`<div class="notice">${s.notes}</div>`}
    ${meta.prices && html`<div class="grid g5">
      <div class="card stat"><div class="lbl">Τιμολόγια</div><div class="val">${live.length}</div></div>
      <div class="card stat"><div class="lbl">Αγορές ${year}</div><div class="val">${eur(totalYear, 0)}</div></div>
      <div class="card stat"><div class="lbl">Σύνολο</div><div class="val">${eur(total, 0)}</div></div>
      <div class=${"card stat click " + (balance > 0.005 ? "owe" : "ok")} onClick=${() => setTab("payments")} title="Δες πληρωμές">
        <div class="lbl" style="display:flex;justify-content:space-between">Υπόλοιπο <button class="btn sm ghost" title="Διόρθωση υπολοίπου" onClick=${(e) => { e.stopPropagation(); setEditBal(true); setTab("payments"); }}>✎</button></div><div class="val">${eur(balance)}</div>
        <div class="small muted">${paid ? `πληρώθηκαν ${eur(paid, 0)}` : "καμία πληρωμή"}</div></div>
      <div class="card stat"><div class="lbl">Είδη</div><div class="val">${prods.length}</div></div>
    </div>`}
    <div class="grid g2">
      <div class="card"><h2>Στοιχεία</h2>${info.length ? html`<table class="tbl"><tbody>${info.map(([k, v]) => html`<tr><td class="muted small" style="width:40%">${k}</td><td>${
        k === "Email" ? html`<a href=${`mailto:${v}`}>${v}</a>` : k === "Τηλέφωνο" ? html`<a href=${`tel:${v}`}>${v}</a>` : k === "Ιστοσελίδα" ? html`<a href=${String(v).startsWith("http") ? v : `https://${v}`} target="_blank" rel="noopener">${v}</a>` : v}</td></tr>`)}</tbody></table>` : html`<div class="empty">Δεν βρέθηκαν στοιχεία ακόμη.</div>`}</div>
      ${meta.prices && html`<div class="card"><h2>Αγορές ανά κατάστημα</h2><div class="list">${Object.entries(perBranch).sort((a, b) => b[1] - a[1]).map(([b, v]) => html`
        <a href=${`#/invoices?branch=${b}&supplier=${s.vat}`}><div class="grow"><div class="t">${bname(meta, b)}</div></div><b class="mono">${eur(v)}</b></a>`)}</div></div>`}
    </div>
    <div class="tabs">
      <button class=${tab === "invoices" ? "on" : ""} onClick=${() => setTab("invoices")}>Τιμολόγια</button>
      ${meta.prices && html`<button class=${tab === "products" ? "on" : ""} onClick=${() => setTab("products")}>Είδη & τιμές</button>`}
      ${meta.prices && html`<button class=${tab === "payments" ? "on" : ""} onClick=${() => { setEditBal(false); setTab("payments"); }}>Πληρωμές${pays.length ? ` (${pays.length})` : ""}</button>`}
    </div>
    ${tab === "payments" && meta.prices ? html`<${SupplierPayments} key=${String(editBal)} editBal=${editBal} s=${s} invs=${live} pays=${pays} total=${total} paid=${paid} opening=${opening} balance=${balance} reload=${d.reload} />`
      : html`<div class="card">${tab === "invoices" ? html`<${InvoiceTable} rows=${invs} meta=${meta} showSupplier=${false} />` : html`<${ProductTable} rows=${prods} showSupplier=${false} />`}</div>`}
  </div>`;
}

const PAY_METHODS = { bank: "Κατάθεση σε τράπεζα", cash: "Μετρητά", card: "Κάρτα", cheque: "Επιταγή", offset: "Συμψηφισμός", other: "Άλλο" };
const BANKS = ["Πειραιώς", "Εθνική", "Eurobank", "Alpha Bank", "Optima", "Attica Bank", "Παγκρήτια", "Συνεταιριστική Χανίων", "Viva", "Revolut"];
const todayISO = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);

async function uploadPaymentDoc(vat, file) {
  const f = await compressImage(file);
  const ext = (f.name?.split(".").pop() || (f.type === "application/pdf" ? "pdf" : "jpg")).toLowerCase().replace(/[^a-z0-9]/g, "") || "bin";
  const path = `${vat}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;
  const { error } = await sb.storage.from("payment-docs").upload(path, f, { contentType: f.type || undefined });
  if (error) throw error;
  return { doc_path: path, doc_name: file.name || `αποδεικτικό.${ext}` };
}
async function openPaymentDoc(p) {
  const w = window.open("", "_blank");
  const { data, error } = await sb.storage.from("payment-docs").createSignedUrl(p.doc_path, 600);
  if (error || !data?.signedUrl) { w?.close(); return toast("Σφάλμα: " + (error?.message ?? "δεν βρέθηκε")); }
  if (w) w.location = data.signedUrl; else location.href = data.signedUrl;
}

function SupplierPayments({ s, invs, pays, total, paid, opening, balance, reload, editBal: editBal0 = false }) {
  const [editBal, setEditBal] = useState(editBal0);
  const [bal, setBal] = useState(String(Math.round(balance * 100) / 100).replace(".", ","));
  const [file, setFile] = useState(null);
  const [fileKey, setFileKey] = useState(0);
  async function saveBalance() {
    const neg = bal.trim().startsWith("-");
    const v = parseAmount(bal.trim().replace(/^-/, ""));
    if (v == null) return toast("Μη έγκυρο ποσό");
    const target = neg ? -v : v;
    // το υπόλοιπο ρυθμίζεται μέσω του υπολοίπου έναρξης: έναρξη = στόχος − τιμολόγια + πληρωμές
    const { error } = await sb.rpc("set_opening_balance", { p_vat: s.vat, p_amount: Math.round((target - total + paid) * 100) / 100 });
    if (error) return toast("Σφάλμα: " + error.message);
    toast(`Υπόλοιπο: ${eur(target)}`); setEditBal(false); reload();
  }
  async function attach(p, fl) {
    if (!fl) return;
    try {
      const doc = await uploadPaymentDoc(s.vat, fl);
      const { error } = await sb.from("supplier_payments").update(doc).eq("id", p.id);
      if (error) throw error;
      toast("Το αποδεικτικό αποθηκεύτηκε"); reload();
    } catch (e) { toast("Σφάλμα: " + e.message); }
  }
  const empty = () => ({ pay_date: todayISO(), amount: "", method: "bank", bank: "", reference: "", note: "" });
  const [f, setF] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [ob, setOb] = useState(String(opening || ""));
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function add(e) {
    e.preventDefault();
    const amount = parseAmount(f.amount);
    if (!amount) return toast("Γράψε ποσό");
    setBusy(true);
    let doc = {};
    try { if (file) doc = await uploadPaymentDoc(s.vat, file); } catch (er) { setBusy(false); return toast("Σφάλμα αρχείου: " + er.message); }
    const { error } = await sb.from("supplier_payments").insert({ supplier_vat: s.vat, pay_date: f.pay_date || todayISO(), amount, method: f.method,
      bank: f.method === "bank" || f.method === "cheque" ? f.bank.trim() || null : null, reference: f.reference.trim() || null, note: f.note.trim() || null, ...doc });
    setBusy(false);
    if (error) return toast("Σφάλμα: " + error.message);
    toast(`Καταχωρήθηκε πληρωμή ${eur(amount)}`); setF(empty()); setFile(null); setFileKey(fileKey + 1); reload();
  }
  async function del(p) {
    if (!confirm(`Διαγραφή πληρωμής ${eur(p.amount)} της ${dt(p.pay_date)};`)) return;
    const { error } = await sb.from("supplier_payments").delete().eq("id", p.id);
    if (error) return toast("Σφάλμα: " + error.message);
    if (p.doc_path) await sb.storage.from("payment-docs").remove([p.doc_path]);
    reload();
  }
  async function saveOpening() {
    const v = ob.trim() === "" ? 0 : parseAmount(ob.replace(/^-/, "")) * (ob.trim().startsWith("-") ? -1 : 1);
    if (v == null || Number.isNaN(v)) return toast("Μη έγκυρο ποσό");
    const { error } = await sb.rpc("set_opening_balance", { p_vat: s.vat, p_amount: v });
    if (error) return toast("Σφάλμα: " + error.message);
    toast("Αποθηκεύτηκε"); reload();
  }
  // καρτέλα: τιμολόγια (+), πιστωτικά (−), πληρωμές (−), με προοδευτικό υπόλοιπο
  const moves = [
    ...invs.map((i) => ({ date: i.issue_date, kind: "inv", text: `${i.series ?? ""} ${i.aa ?? ""}`.trim() || `ΜΑΡΚ ${i.mark}`, sub: isCredit(i.inv_type) ? "Πιστωτικό" : "Τιμολόγιο", amt: (isCredit(i.inv_type) ? -1 : 1) * Number(i.total_gross ?? 0), href: `#/invoice/${i.id}` })),
    ...pays.map((p) => ({ date: p.pay_date, kind: "pay", text: PAY_METHODS[p.method] ?? p.method, sub: [p.bank, p.reference && `αρ. ${p.reference}`, p.note].filter(Boolean).join(" · "), amt: -Number(p.amount), p })),
  ].sort((a, b) => String(a.date).localeCompare(String(b.date)) || (a.kind === "inv" ? -1 : 1));
  let run = opening;
  moves.forEach((m) => { run += m.amt; m.bal = run; });
  const [showAll, setShowAll] = useState(false);
  const shownMoves = [...moves].reverse().slice(0, showAll ? undefined : 60);

  return html`<div class="stack">
    <div class="card">
      <h2>Νέα πληρωμή</h2>
      <form class="payform" onSubmit=${add}>
        <div class="field"><label class="f">Ημερομηνία</label><input class="input" type="date" value=${f.pay_date} onInput=${set("pay_date")} /></div>
        <div class="field"><label class="f">Ποσό €</label><input class="input" inputmode="decimal" placeholder="π.χ. 1.250,00" value=${f.amount} onInput=${set("amount")} required /></div>
        <div class="field"><label class="f">Τρόπος</label><select class="input" value=${f.method} onChange=${set("method")}>${Object.entries(PAY_METHODS).map(([k, l]) => html`<option value=${k}>${l}</option>`)}</select></div>
        ${(f.method === "bank" || f.method === "cheque") && html`<div class="field"><label class="f">Τράπεζα</label><input class="input" list="banks" value=${f.bank} onInput=${set("bank")} placeholder="π.χ. Πειραιώς" /><datalist id="banks">${BANKS.map((b) => html`<option value=${b} />`)}</datalist></div>`}
        <div class="field"><label class="f">${f.method === "cheque" ? "Αριθμός επιταγής" : "Αριθμός συναλλαγής"}</label><input class="input" value=${f.reference} onInput=${set("reference")} placeholder="π.χ. 2026120112345" /></div>
        <div class="field"><label class="f">Σημείωση</label><input class="input" value=${f.note} onInput=${set("note")} placeholder="προαιρετικό" /></div>
        <div class="field"><label class="f">Αποδεικτικό (PDF ή φωτογραφία)</label><input key=${fileKey} class="input" type="file" accept="application/pdf,image/*" onChange=${(e) => setFile(e.target.files?.[0] ?? null)} /></div>
        <div class="field"><button class="btn" disabled=${busy}>${busy ? "Αποθήκευση…" : "+ Καταχώρηση πληρωμής"}</button></div>
      </form>
    </div>
    <div class="grid g4">
      <div class="card stat"><div class="lbl">Υπόλοιπο έναρξης</div><div class="val">${eur(opening)}</div><div class="small muted">01/01/2026</div></div>
      <div class="card stat"><div class="lbl">+ Τιμολόγια</div><div class="val">${eur(total)}</div><div class="small muted">μείον πιστωτικά</div></div>
      <div class="card stat"><div class="lbl">− Πληρωμές</div><div class="val">${eur(paid)}</div><div class="small muted">${pays.length} πληρωμές</div></div>
      <div class=${"card stat " + (balance > 0.005 ? "owe" : "ok")}>
        <div class="lbl" style="display:flex;justify-content:space-between">= Υπόλοιπο ${!editBal && html`<button class="btn sm ghost" title="Διόρθωση υπολοίπου" onClick=${() => { setBal(String(Math.round(balance * 100) / 100).replace(".", ",")); setEditBal(true); }}>✎</button>`}</div>
        ${editBal ? html`<div class="row" style="gap:6px;margin-top:6px"><input class="input" inputmode="decimal" style="max-width:140px" value=${bal} onInput=${(e) => setBal(e.target.value)} onKeyDown=${(e) => e.key === "Enter" && saveBalance()} autofocus />
            <button class="btn sm" onClick=${saveBalance}>OK</button><button class="btn sm ghost" onClick=${() => setEditBal(false)}>Άκυρο</button></div>
            <div class="small muted" style="margin-top:4px">Γράψε πόσα χρωστάς σήμερα (π.χ. από την καρτέλα του προμηθευτή)</div>`
          : html`<div class="val">${eur(balance)}</div><div class="small muted">${balance > 0.005 ? "χρωστάτε" : balance < -0.005 ? "σας χρωστάει (πίστωση)" : "εξοφλημένος"}</div>`}
      </div>
    </div>
    <div class="card">
      <h2>Καρτέλα προμηθευτή</h2>
      ${!moves.length ? html`<div class="empty">Δεν υπάρχουν κινήσεις.</div>` : html`<div class="scroll-x"><table class="tbl">
        <thead><tr><th>Ημ/νία</th><th>Κίνηση</th><th class="num">Χρέωση</th><th class="num">Πίστωση</th><th class="num">Υπόλοιπο</th><th></th></tr></thead>
        <tbody>${shownMoves.map((m) => html`<tr class=${m.href ? "click" : ""} onClick=${() => m.href && (location.hash = m.href)}>
          <td>${dt(m.date)}</td>
          <td>${m.kind === "pay" ? html`<span class="pill good">Πληρωμή</span> ` : ""}<b>${m.text}</b>${m.sub ? html`<div class="small muted">${m.sub}</div>` : ""}</td>
          <td class="num">${m.amt > 0 ? eur(m.amt) : ""}</td><td class="num">${m.amt < 0 ? eur(-m.amt) : ""}</td>
          <td class="num"><b>${eur(m.bal)}</b></td>
          <td style="white-space:nowrap">${m.kind === "pay" && html`
            ${m.p.doc_path ? html`<button class="btn sm ghost" title=${m.p.doc_name ?? "Αποδεικτικό"} onClick=${(e) => { e.stopPropagation(); openPaymentDoc(m.p); }}>📄</button>`
              : html`<label class="btn sm ghost" title="Πρόσθεσε αποδεικτικό (PDF)" onClick=${(e) => e.stopPropagation()}>📎<input type="file" accept="application/pdf,image/*" style="display:none" onChange=${(e) => attach(m.p, e.target.files?.[0])} /></label>`}
            <button class="btn sm ghost" title="Διαγραφή" onClick=${(e) => { e.stopPropagation(); del(m.p); }}>✕</button>`}</td></tr>`)}
          <tr><td></td><td class="muted">Υπόλοιπο έναρξης 01/01/2026</td><td></td><td></td><td class="num">${eur(opening)}</td><td></td></tr></tbody>
      </table></div>
      ${moves.length > 60 && !showAll && html`<div class="row" style="justify-content:center;margin-top:10px"><button class="btn sm ghost" onClick=${() => setShowAll(true)}>Όλες οι κινήσεις (${moves.length})</button></div>`}`}
    </div>
    <details class="card"><summary><b>Υπόλοιπο έναρξης</b> <span class="small muted">· ό,τι χρωστούσατε στις 01/01/2026, πριν από τα τιμολόγια της εφαρμογής</span></summary>
      <div class="row" style="margin-top:10px"><input class="input" inputmode="decimal" style="max-width:200px" value=${ob} onInput=${(e) => setOb(e.target.value)} placeholder="0,00" />
        <button class="btn" onClick=${saveOpening}>Αποθήκευση</button></div>
      <p class="small muted">Αν ο προμηθευτής σας χρωστάει (π.χ. προκαταβολή), γράψε αρνητικό ποσό, π.χ. -500.</p>
    </details>
  </div>`;
}

function ProductTable({ rows: all, showSupplier = true }) {
  const [shown, setShown] = useState(200);
  const rows = all.slice(0, shown);
  if (!all.length) return html`<div class="empty">Δεν υπάρχουν είδη ακόμη. Τα είδη έρχονται από τα ηλεκτρονικά τιμολόγια παρόχων.</div>`;
  return html`<div class="scroll-x"><table class="tbl">
    <thead><tr><th>Είδος</th>${showSupplier && html`<th class="hide-sm">Προμηθευτής</th>`}<th class="num">Τελ. τιμή</th><th class="num">Μεταβολή</th><th class="num hide-sm">Από αρχή</th><th class="num hide-sm">Ελάχ. / Μέγ.</th><th class="hide-sm">Τελ. αγορά</th></tr></thead>
    <tbody>${rows.map((p) => html`<tr class="click" onClick=${() => (location.hash = `#/product/${p.product_id}`)}>
      <td><b>${p.product_name ?? p.code}</b><div class="small muted">${p.unit ?? ""}${p.code ? ` · ${p.code}` : ""} · ${p.purchases} αγορές</div></td>
      ${showSupplier && html`<td class="hide-sm">${p.supplier_name ?? p.supplier_vat}</td>`}
      <td class="num"><b>${price(p.last_price)}</b></td>
      <td class="num"><${Change} a=${p.last_price} b=${p.prev_price} /></td>
      <td class="num hide-sm"><${Change} a=${p.last_price} b=${p.first_price} /></td>
      <td class="num hide-sm small">${price(p.min_price)} / ${price(p.max_price)}</td>
      <td class="hide-sm">${dt(p.last_date)}</td></tr>`)}</tbody></table>
    ${all.length > shown && html`<div class="row" style="justify-content:center;margin-top:12px"><span class="small muted">Εμφανίζονται ${shown} από ${all.length}</span>
      <button class="btn sm ghost" onClick=${() => setShown(shown + 500)}>Δείξε περισσότερα</button><button class="btn sm ghost" onClick=${() => setShown(all.length)}>Όλα</button></div>`}</div>`;
}

function Products({ meta }) {
  const [t, setT] = useState("");
  const [sort, setSort] = useState("change");
  const d = useLoad(() => fetchAll(() => sb.from("product_stats").select("*").order("product_id")), []);
  const rows = useMemo(() => {
    let r = (d.data ?? []).filter((p) => `${p.product_name ?? ""} ${p.code ?? ""} ${p.supplier_name ?? ""}`.toLowerCase().includes(t.toLowerCase()));
    const ch = (p) => pct(p.last_price, p.prev_price) ?? -Infinity;
    if (sort === "change") r = r.sort((a, b) => ch(b) - ch(a));
    if (sort === "name") r = r.sort((a, b) => (a.product_name ?? "").localeCompare(b.product_name ?? "", "el"));
    if (sort === "recent") r = r.sort((a, b) => (b.last_date ?? "").localeCompare(a.last_date ?? ""));
    if (sort === "spend") r = r.sort((a, b) => Number(b.total_net ?? 0) - Number(a.total_net ?? 0));
    return r;
  }, [d.data, t, sort]);
  const ups = (d.data ?? []).filter((p) => (pct(p.last_price, p.prev_price) ?? 0) > 0.05).length;
  const downs = (d.data ?? []).filter((p) => (pct(p.last_price, p.prev_price) ?? 0) < -0.05).length;
  return html`<div>
    <div class="head"><div><h1>Τιμές ειδών</h1><p class="sub">${(d.data ?? []).length} είδη · <span class="up">${ups} ακρίβυναν</span> · <span class="down">${downs} φθήνυναν</span> στην τελευταία αγορά</p></div></div>
    <div class="filters">
      <input class="input" placeholder="Αναζήτηση είδους, κωδικού ή προμηθευτή" value=${t} onInput=${(e) => setT(e.target.value)} />
      <select class="input" style="flex:0 1 220px" value=${sort} onChange=${(e) => setSort(e.target.value)}>
        <option value="change">Μεγαλύτερη αύξηση πρώτα</option><option value="recent">Πιο πρόσφατα</option>
        <option value="spend">Μεγαλύτερη δαπάνη</option><option value="name">Αλφαβητικά</option></select>
    </div>
    <div class="card">${d.loading && !d.data ? html`<div class="muted">Φόρτωση…</div>` : html`<${ProductTable} rows=${rows} />`}</div>
  </div>`;
}

function ProductView({ id, meta }) {
  const d = useLoad(async () => {
    const [stat, hist] = await Promise.all([
      q(sb.from("product_stats").select("*").eq("product_id", id).single()),
      q(sb.from("price_history").select("*").eq("product_id", id).order("issue_date", { ascending: false })),
    ]);
    return { stat, hist };
  }, [id]);
  if (d.loading && !d.data) return html`<div class="muted">Φόρτωση…</div>`;
  if (d.error) return html`<div class="notice err">${d.error}</div>`;
  const { stat: s, hist } = d.data;
  return html`<div class="stack">
    <a class="back" href="javascript:history.back()">← Πίσω</a>
    <div class="head"><div><h1>${s.product_name ?? s.code}</h1>
      <p class="sub"><a href=${`#/supplier/${s.supplier_vat}`}>${s.supplier_name ?? s.supplier_vat}</a>${s.code ? ` · Κωδ. ${s.code}` : ""}${s.unit ? ` · ανά ${s.unit}` : ""}</p></div></div>
    <div class="grid g4">
      <div class="card stat"><div class="lbl">Τελευταία τιμή</div><div class="val">${price(s.last_price)}</div><div class="small"><${Change} a=${s.last_price} b=${s.prev_price} /> από προηγούμενη</div></div>
      <div class="card stat"><div class="lbl">Μέση τιμή</div><div class="val">${price(s.avg_price)}</div></div>
      <div class="card stat"><div class="lbl">Ελάχ. / Μέγ.</div><div class="val" style="font-size:19px;padding-top:4px">${price(s.min_price)} / ${price(s.max_price)}</div></div>
      <div class="card stat"><div class="lbl">Σύνολο αγορών</div><div class="val">${eur(s.total_net, 0)}</div><div class="small muted">${qty(s.total_qty)} ${s.unit ?? ""}</div></div>
    </div>
    <div class="card"><h2>Εξέλιξη τιμής</h2><${PriceChart} points=${hist} branchMap=${meta.branchMap} /></div>
    <div class="card"><h2>Ιστορικό αγορών</h2><div class="scroll-x"><table class="tbl">
      <thead><tr><th>Ημ/νία</th><th>Κατάστημα</th><th class="num">Ποσότητα</th><th class="num">Τιμή</th><th class="num">Μεταβολή</th><th class="num hide-sm">Αξία</th></tr></thead>
      <tbody>${hist.map((r, i) => html`<tr class="click" onClick=${() => (location.hash = `#/invoice/${r.invoice_id}`)}>
        <td class="mono">${dt(r.issue_date)}</td><td>${bname(meta, r.branch_no)}</td>
        <td class="num">${qty(r.quantity)} ${r.unit ?? ""}</td><td class="num"><b>${price(r.unit_price)}</b></td>
        <td class="num"><${Change} a=${r.unit_price} b=${hist[i + 1]?.unit_price} /></td><td class="num hide-sm">${eur(r.net_value)}</td></tr>`)}</tbody></table></div></div>
  </div>`;
}

/* ---------- Ζ ταμειακών ---------- */
const isoDate = (d) => d.toISOString().slice(0, 10);
function zRange(preset) {
  const now = new Date(); const y = now.getFullYear(), m = now.getMonth();
  const loc = (yy, mm, dd) => isoDate(new Date(Date.UTC(yy, mm, dd)));
  switch (preset) {
    case "month": return [loc(y, m, 1), loc(y, m + 1, 0)];
    case "lastmonth": return [loc(y, m - 1, 1), loc(y, m, 0)];
    case "30": return [isoDate(new Date(Date.now() - 29 * 864e5)), isoDate(now)];
    case "lastyear": return [loc(y - 1, 0, 1), loc(y - 1, 11, 31)];
    default: return [loc(y, 0, 1), isoDate(now)]; // year
  }
}
const shiftYear = (iso, k) => { const [y, mm, d] = iso.split("-").map(Number); return isoDate(new Date(Date.UTC(y + k, mm - 1, Math.min(d, 28 + (mm === 2 ? 0 : 3))))); };
const monthName = (ym) => new Date(ym + "-01T00:00:00").toLocaleDateString("el-GR", { month: "long", year: "numeric" });

function ZBars({ points }) {
  if (!points.length) return null;
  const W = 760, H = 220, P = { l: 56, r: 10, t: 10, b: 26 };
  const max = Math.max(...points.map((p) => p.v), 1);
  const bw = (W - P.l - P.r) / points.length;
  const Y = (v) => H - P.b - (v / max) * (H - P.t - P.b);
  const ticks = [0, 0.5, 1].map((f) => max * f);
  const every = Math.ceil(points.length / 8);
  return html`<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Τζίρος">
    ${ticks.map((v) => html`<g><line class="axis" x1=${P.l} x2=${W - P.r} y1=${Y(v)} y2=${Y(v)} /><text x=${P.l - 8} y=${Y(v) + 4} text-anchor="end">${eur(v, 0)}</text></g>`)}
    ${points.map((p, i) => html`<g><rect x=${P.l + i * bw + bw * 0.15} y=${Y(p.v)} width=${Math.max(1, bw * 0.7)} height=${Math.max(0, H - P.b - Y(p.v))} rx="2" fill=${p.prev ? "#c9d4cf" : "#1f3a34"}><title>${p.label} · ${eur(p.v)}</title></rect>
      ${i % every === 0 && html`<text x=${P.l + i * bw + bw / 2} y=${H - 8} text-anchor="middle">${p.short}</text>`}</g>`)}
  </svg></div>`;
}

// Ταμειακές που στέλνουν Ζ με λάθος αριθμό εγκατάστασης (π.χ. #7121): αντιστοίχιση ταμειακής → καταστήματος
function ZRegisters({ meta, onChange }) {
  const d = useLoad(async () => ({ regs: (await q(sb.from("z_register_stats").select("*").order("label"))) ?? [] }), []);
  const [open, setOpen] = useState(false);
  const regs = d.data?.regs ?? [];
  if (!regs.length) return null;
  const pending = regs.filter((r) => r.branch_no == null).length;
  async function setB(r, v) {
    const b = v === "" ? null : Number(v);
    const { data, error } = await sb.rpc("set_z_register_branch", { p_id: r.id, p_branch: b });
    if (error) return toast("Σφάλμα: " + error.message);
    toast(b == null ? `${r.label}: χωρίς κατάστημα` : `${r.label} → ${bname(meta, b)} (${data} Ζ)`);
    d.reload(); onChange?.();
  }
  const used = new Set(regs.map((r) => r.branch_no).filter((b) => b != null));
  async function rename(r, v) {
    v = v.trim();
    if (!v || v === r.label) return;
    const { error } = await sb.rpc("set_z_register_label", { p_id: r.id, p_label: v });
    if (error) return toast("Σφάλμα: " + error.message);
    toast("Αποθηκεύτηκε"); d.reload();
  }
  return html`<div class=${"card" + (pending ? " warnbox" : "")}>
    <div class="row" style="justify-content:space-between;align-items:center;cursor:pointer" onClick=${() => setOpen(!open)}>
      <h2 style="margin:0">Ταμειακές με λάθος αριθμό καταστήματος (#${regs[0].src_branch})</h2>
      <span class="small ${pending ? "" : "muted"}">${pending ? `${pending} χωρίς κατάστημα` : "όλες αντιστοιχισμένες"} ${open ? "▴" : "▾"}</span>
    </div>
    ${(open || pending > 0) && html`
    <p class="small muted">Αυτές οι ταμειακές στέλνουν τα Ζ τους στο myDATA με αριθμό εγκατάστασης ${regs[0].src_branch} αντί για το σωστό κατάστημα. Τις ξεχώρισα από τη συνεχόμενη αρίθμηση των Ζ. Διάλεξε σε ποιο κατάστημα ανήκει η καθεμία· ο πιο εύκολος έλεγχος είναι ο <b>τελευταίος αριθμός Ζ</b> που έβγαλε η ταμειακή. Τα επόμενα Ζ της ίδιας ταμειακής θα πηγαίνουν αυτόματα στο ίδιο κατάστημα. Το όνομα (Ταμειακή Α, Β…) μπορείς να το αλλάξεις, π.χ. σε σειριακό ή σε θέση της ταμειακής.</p>
    <div class="scroll-x"><table class="tbl">
      <thead><tr><th>Ταμειακή</th><th class="num">Τελευταίο Ζ</th><th>Περίοδος</th><th class="num hide-sm">Ζ</th><th class="num">Τζίρος</th><th class="num hide-sm">Μ.Ο./ημέρα</th><th>Κατάστημα</th></tr></thead>
      <tbody>${regs.map((r) => { const s = { gross: Number(r.gross ?? 0), n: r.docs ?? 0, days: { size: r.days ?? 0 } }; return html`<tr>
        <td><input class="input" style="min-width:150px;font-weight:600" value=${r.label} title="Γράψε π.χ. τον σειριακό της ταμειακής" onChange=${(e) => rename(r, e.target.value)} onKeyDown=${(e) => e.key === "Enter" && e.target.blur()} /></td>
        <td class="num mono"><b>Ζ ${r.last_aa}</b><div class="small muted">${dt(r.last_date)}</div></td>
        <td class="small">${dt(r.first_date)} – ${dt(r.last_date)}<div class="muted">από Ζ ${r.first_aa}</div></td>
        <td class="num hide-sm">${s.n}</td><td class="num"><b>${eur(s.gross, 0)}</b></td>
        <td class="num hide-sm">${s.days.size ? eur(s.gross / s.days.size, 0) : "—"}</td>
        <td><select class="input" style="min-width:170px" value=${r.branch_no ?? ""} onChange=${(e) => setB(r, e.target.value)}>
          <option value="">— διάλεξε κατάστημα —</option>
          ${meta.branches.filter((b) => b.branch_no !== r.src_branch).map((b) => html`<option value=${b.branch_no}>${b.name}${used.has(b.branch_no) && b.branch_no !== r.branch_no ? " ✓" : ""}</option>`)}
        </select></td></tr>`; })}</tbody>
    </table></div>`}
  </div>`;
}

function ZPage({ meta }) {
  const [preset, setPreset] = useState("year");
  const [custom, setCustom] = useState(zRange("year"));
  const [branch, setBranch] = useState("");
  const [busy, setBusy] = useState(false);
  const [from, to] = preset === "custom" ? custom : zRange(preset);
  const d = useLoad(async () => {
    const load = (a, b) => fetchAll(() => {
      let qq = sb.from("z_daily").select("*").gte("issue_date", a).lte("issue_date", b).order("issue_date").order("branch_no");
      if (branch !== "") qq = qq.eq("branch_no", Number(branch));
      return qq;
    });
    const [cur, prev, series, st] = await Promise.all([
      load(from, to), load(shiftYear(from, -1), shiftYear(to, -1)),
      q(sb.from("z_series_stats").select("*").order("gross", { ascending: false })),
      q(sb.from("sync_state").select("z_last_run_at,z_last_ok_at,z_last_error,z_next_partition_key").single()),
    ]);
    return { cur, prev, series, st };
  }, [from, to, branch]);

  async function syncNow() {
    setBusy(true);
    const { data: { session } } = await sb.auth.getSession();
    const r = await fetch(`${SUPABASE_URL}/functions/v1/z-sync`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.access_token}`, apikey: SUPABASE_KEY }, body: "{}" }).then((x) => x.json()).catch((e) => ({ ok: false, error: e.message }));
    setBusy(false);
    toast(r.ok ? (r.z_added ? `Κατέβηκαν ${r.z_added} Ζ` : r.skipped ? "Τρέχει ήδη συγχρονισμός" : "Δεν υπάρχουν νέα Ζ") : "Σφάλμα: " + r.error);
    d.reload();
  }
  async function toggleSeries(sr) {
    if (sr.excluded) await sb.from("z_excluded_series").delete().eq("series", sr.series);
    else await sb.from("z_excluded_series").insert({ series: sr.series, note: "εξαίρεση από τον χρήστη" });
    d.reload();
  }

  const data = d.data;
  const cur = data?.cur ?? [], prev = data?.prev ?? [];
  const sum = (rows, k = "gross") => rows.reduce((a, r) => a + Number(r[k] ?? 0), 0);
  const total = sum(cur), totalPrev = sum(prev);
  const days = new Set(cur.map((r) => r.issue_date)).size;
  // ανά κατάστημα
  const byB = {}; const byBPrev = {}; const daysB = {};
  cur.forEach((r) => { byB[r.branch_no] = (byB[r.branch_no] ?? 0) + Number(r.gross); (daysB[r.branch_no] ??= new Set()).add(r.issue_date); });
  prev.forEach((r) => { byBPrev[r.branch_no] = (byBPrev[r.branch_no] ?? 0) + Number(r.gross); });
  const stores = [...new Set([...Object.keys(byB), ...Object.keys(byBPrev)])].map(Number).sort((a, b) => (byB[b] ?? 0) - (byB[a] ?? 0));
  // ημερήσια ή μηνιαία
  const spanDays = (new Date(to) - new Date(from)) / 864e5 + 1;
  const monthly = spanDays > 62;
  const keyOf = (dte) => monthly ? dte.slice(0, 7) : dte;
  const grid = {};
  cur.forEach((r) => { const k = keyOf(r.issue_date); (grid[k] ??= {}); grid[k][r.branch_no] = (grid[k][r.branch_no] ?? 0) + Number(r.gross); });
  const keys = Object.keys(grid).sort().reverse();
  const points = [...keys].reverse().map((k) => ({ v: Object.values(grid[k]).reduce((a, b) => a + b, 0), label: monthly ? monthName(k) : dt(k), short: monthly ? k.slice(5) + "/" + k.slice(2, 4) : k.slice(8) + "/" + k.slice(5, 7) }));
  const colStores = stores.filter((b) => byB[b]);
  const st = data?.st;

  return html`<div class="stack">
    <div class="head"><div><h1>Ζ Ταμειακών</h1><p class="sub">Τζίρος λιανικής ανά κατάστημα από τα Ζ που διαβιβάζονται στο myDATA</p></div>
      <button class="btn" disabled=${busy} onClick=${syncNow}>${busy ? "Συγχρονισμός…" : "↻ Λήψη Ζ τώρα"}</button></div>
    ${st?.z_last_error && html`<div class="notice err"><b>Σφάλμα λήψης Ζ:</b> ${st.z_last_error}</div>`}
    ${st?.z_next_partition_key && html`<div class="notice">Η λήψη των παλιών Ζ συνεχίζεται στο παρασκήνιο, τα σύνολα θα συμπληρωθούν σε λίγα λεπτά.</div>`}
    <div class="tabs">${[["month", "Αυτός ο μήνας"], ["lastmonth", "Προηγ. μήνας"], ["30", "30 ημέρες"], ["year", "Φέτος"], ["lastyear", "Πέρσι"], ["custom", "Επιλογή…"]].map(([k, l]) => html`<button class=${preset === k ? "on" : ""} onClick=${() => setPreset(k)}>${l}</button>`)}</div>
    <div class="filters">
      ${preset === "custom" && html`<input class="input" type="date" value=${custom[0]} onChange=${(e) => setCustom([e.target.value, custom[1]])} /><input class="input" type="date" value=${custom[1]} onChange=${(e) => setCustom([custom[0], e.target.value])} />`}
      <select class="input" value=${branch} onChange=${(e) => setBranch(e.target.value)}><option value="">Όλα τα καταστήματα</option>${meta.branches.map((b) => html`<option value=${b.branch_no}>${b.name}</option>`)}</select>
    </div>
    ${d.loading && !data ? html`<div class="muted">Φόρτωση…</div>` : html`
    <div class="grid g4">
      <div class="card stat"><div class="lbl">Τζίρος (με ΦΠΑ)</div><div class="val">${eur(total, 0)}</div><div class="small">${totalPrev ? html`<${Change} upIsGood=${true} a=${total} b=${totalPrev} /> από πέρσι (${eur(totalPrev, 0)})` : html`<span class="muted">${dt(from)} – ${dt(to)}</span>`}</div></div>
      <div class="card stat"><div class="lbl">Καθαρά</div><div class="val">${eur(sum(cur, "net"), 0)}</div><div class="small muted">ΦΠΑ ${eur(sum(cur, "vat"), 0)}</div></div>
      <div class="card stat"><div class="lbl">Ημέρες με τζίρο</div><div class="val">${days}</div></div>
      <div class="card stat"><div class="lbl">Μέσος όρος / ημέρα</div><div class="val">${eur(days ? total / days : 0, 0)}</div></div>
    </div>
    <div class="card"><h2>${monthly ? "Τζίρος ανά μήνα" : "Τζίρος ανά ημέρα"}</h2>${points.length ? html`<${ZBars} points=${points} />` : html`<div class="empty">Δεν υπάρχουν Ζ για την περίοδο.</div>`}</div>
    <div class="card"><h2>Ανά κατάστημα</h2>${!stores.length ? html`<div class="empty">Δεν υπάρχουν Ζ για την περίοδο.</div>` : html`<div class="scroll-x"><table class="tbl">
      <thead><tr><th>Κατάστημα</th><th class="num">Τζίρος</th><th class="num hide-sm">Μερίδιο</th><th class="num hide-sm">Ημέρες</th><th class="num hide-sm">Μ.Ο./ημέρα</th><th class="num">Πέρσι</th><th class="num">Μεταβολή</th></tr></thead>
      <tbody>${stores.map((b) => html`<tr class="click" onClick=${() => setBranch(String(b))}>
        <td><b>${bname(meta, b)}</b></td><td class="num"><b>${eur(byB[b] ?? 0)}</b></td>
        <td class="num hide-sm">${total ? ((100 * (byB[b] ?? 0)) / total).toFixed(1) + "%" : "—"}</td>
        <td class="num hide-sm">${daysB[b]?.size ?? 0}</td><td class="num hide-sm">${daysB[b]?.size ? eur((byB[b] ?? 0) / daysB[b].size, 0) : "—"}</td>
        <td class="num muted">${byBPrev[b] ? eur(byBPrev[b]) : "—"}</td><td class="num"><${Change} upIsGood=${true} a=${byB[b] ?? 0} b=${byBPrev[b]} /></td></tr>`)}
      <tr><td><b>Σύνολο</b></td><td class="num"><b>${eur(total)}</b></td><td class="hide-sm"></td><td class="num hide-sm">${days}</td><td class="hide-sm"></td><td class="num muted">${totalPrev ? eur(totalPrev) : "—"}</td><td class="num"><${Change} upIsGood=${true} a=${total} b=${totalPrev} /></td></tr>
      </tbody></table></div>`}</div>
    <${ZRegisters} meta=${meta} onChange=${d.reload} />
    ${keys.length > 0 && html`<div class="card"><h2>${monthly ? "Ανά μήνα και κατάστημα" : "Ανά ημέρα και κατάστημα"}</h2><div class="scroll-x"><table class="tbl">
      <thead><tr><th>${monthly ? "Μήνας" : "Ημέρα"}</th><th class="num">Σύνολο</th>${colStores.map((b) => html`<th class="num">${bname(meta, b)}</th>`)}</tr></thead>
      <tbody>${keys.map((k) => { const row = grid[k]; const t = Object.values(row).reduce((a, x) => a + x, 0); return html`<tr>
        <td class="mono" style="white-space:nowrap">${monthly ? monthName(k) : new Date(k + "T00:00:00").toLocaleDateString("el-GR", { weekday: "short", day: "2-digit", month: "2-digit", year: "2-digit" })}</td>
        <td class="num"><b>${eur(t)}</b></td>${colStores.map((b) => html`<td class="num">${row[b] ? eur(row[b]) : html`<span class="muted">—</span>`}</td>`)}</tr>`; })}</tbody>
    </table></div></div>`}
    <details class="card"><summary><b>Πηγές Ζ (σειρές)</b> <span class="small muted">· έλεγχος για διπλομέτρηση</span></summary>
      <p class="small muted">Το σύνολο αθροίζει όλες τις σειρές. Το <b>FIM_AADE_*</b> το δημιουργεί αυτόματα η ΑΑΔΕ από τις ταμειακές (esend). Το <b>Ζ-</b> και άλλες σειρές στέλνονται από λογιστή ή πρόγραμμα. Αν μια σειρά είναι διπλή εγγραφή του ίδιου τζίρου, εξαίρεσέ την.</p>
      <div class="scroll-x"><table class="tbl"><thead><tr><th>Σειρά</th><th class="num">Ζ</th><th class="num">Καταστήματα</th><th>Από – Έως</th><th class="num">Σύνολο</th><th></th></tr></thead>
      <tbody>${(data.series ?? []).map((sr) => html`<tr style=${sr.excluded ? "opacity:.5" : ""}><td class="mono">${sr.series ?? "—"}</td><td class="num">${sr.docs}</td><td class="num">${sr.branches}</td><td class="small">${dt(sr.first_date)} – ${dt(sr.last_date)}</td><td class="num">${eur(sr.gross, 0)}</td>
        <td class="right"><button class="btn sm ghost" onClick=${() => toggleSeries(sr)}>${sr.excluded ? "Επαναφορά" : "Εξαίρεση"}</button></td></tr>`)}</tbody></table></div>
      <p class="small muted">Τελευταία λήψη: ${dtt(st?.z_last_ok_at)}</p>
    </details>`}
  </div>`;
}

/* ---------- ΦΠΑ ανά κατάστημα ---------- */
const MONTHS_EL = ["Ιαν", "Φεβ", "Μαρ", "Απρ", "Μάι", "Ιούν", "Ιούλ", "Αύγ", "Σεπ", "Οκτ", "Νοέ", "Δεκ"];
const periodKey = (iso, g) => { const y = iso.slice(0, 4), m = Number(iso.slice(5, 7)); return g === "year" ? y : g === "quarter" ? `${y}-Q${Math.ceil(m / 3)}` : iso.slice(0, 7); };
const periodLabel = (k) => k.includes("Q") ? `${k.slice(6)}ο τρίμηνο ${k.slice(0, 4)}` : k.length === 4 ? `Έτος ${k}` : `${MONTHS_EL[Number(k.slice(5, 7)) - 1]} ${k.slice(0, 4)}`;
const EMPTY = () => ({ income_net: 0, output_vat: 0, income_gross: 0, expense_net: 0, input_vat: 0, expense_gross: 0, invoices: 0, z_days: 0 });
const addRow = (a, r) => { for (const k of Object.keys(a)) a[k] += Number(r[k] ?? 0); return a; };

function VatAmount({ v }) {
  if (Math.abs(v) < 0.005) return html`<span class="muted">0,00 €</span>`;
  return v > 0 ? html`<b class="up">${eur(v)}</b> <span class="small muted">πληρωτέο</span>` : html`<b class="down">${eur(-v)}</b> <span class="small muted">πιστωτικό</span>`;
}

function VatPage({ meta }) {
  const now = new Date();
  const [g, setG] = useState("quarter");
  const [year, setYear] = useState(String(now.getFullYear()));
  const [branch, setBranch] = useState("");
  const d = useLoad(() => fetchAll(() => sb.from("vat_monthly").select("*").order("month").order("branch_no")), []);
  const rows = (d.data ?? []).filter((r) => r.month.startsWith(year) && (branch === "" || String(r.branch_no) === branch));
  const years = [...new Set((d.data ?? []).map((r) => r.month.slice(0, 4)))].sort().reverse();
  if (!years.includes(year) && years.length && !d.loading) setTimeout(() => setYear(years[0]), 0);

  // ανά περίοδο
  const byP = {};
  rows.forEach((r) => addRow(byP[periodKey(r.month, g)] ??= EMPTY(), r));
  const periods = Object.keys(byP).sort();
  const [sel, setSel] = useState(null);
  const selected = sel && byP[sel] ? sel : periods[periods.length - 1];
  // ανά κατάστημα για την επιλεγμένη περίοδο
  const byB = {};
  rows.filter((r) => periodKey(r.month, g) === selected).forEach((r) => addRow(byB[r.branch_no ?? "none"] ??= EMPTY(), r));
  const stores = Object.keys(byB).sort((a, b) => (byB[b].output_vat - byB[b].input_vat) - (byB[a].output_vat - byB[a].input_vat));
  const tot = byP[selected] ?? EMPTY();
  const year_t = Object.values(byP).reduce((a, x) => addRow(a, x), EMPTY());

  return html`<div class="stack">
    <div class="head"><div><h1>ΦΠΑ & αποτέλεσμα</h1><p class="sub">Έσοδα από τα Ζ ταμειακών, έξοδα από τα τιμολόγια προμηθευτών, ανά κατάστημα</p></div></div>
    <div class="tabs">${[["month", "Μήνας"], ["quarter", "Τρίμηνο"], ["year", "Έτος"]].map(([k, l]) => html`<button class=${g === k ? "on" : ""} onClick=${() => { setG(k); setSel(null); }}>${l}</button>`)}</div>
    <div class="filters">
      <select class="input" style="flex:0 1 140px" value=${year} onChange=${(e) => { setYear(e.target.value); setSel(null); }}>${(years.length ? years : [year]).map((y) => html`<option value=${y}>${y}</option>`)}</select>
      ${g !== "year" && html`<select class="input" style="flex:0 1 220px" value=${selected ?? ""} onChange=${(e) => setSel(e.target.value)}>${periods.map((k) => html`<option value=${k}>${periodLabel(k)}</option>`)}</select>`}
      <select class="input" value=${branch} onChange=${(e) => setBranch(e.target.value)}><option value="">Όλα τα καταστήματα</option>${meta.branches.map((b) => html`<option value=${b.branch_no}>${b.name}</option>`)}</select>
    </div>
    ${d.loading && !d.data ? html`<div class="muted">Φόρτωση…</div>` : !selected ? html`<div class="card"><div class="empty">Δεν υπάρχουν στοιχεία για το ${year}.</div></div>` : html`
    <div class="grid g4">
      <div class="card stat"><div class="lbl">Έσοδα (καθαρά) · ${periodLabel(selected)}</div><div class="val">${eur(tot.income_net, 0)}</div><div class="small muted">ΦΠΑ εκροών ${eur(tot.output_vat, 0)}</div></div>
      <div class="card stat"><div class="lbl">Έξοδα (καθαρά)</div><div class="val">${eur(tot.expense_net, 0)}</div><div class="small muted">ΦΠΑ εισροών ${eur(tot.input_vat, 0)} · ${tot.invoices} τιμολ.</div></div>
      <div class="card stat"><div class="lbl">ΦΠΑ περιόδου</div><div class="val" style="font-size:20px;padding-top:4px"><${VatAmount} v=${tot.output_vat - tot.input_vat} /></div></div>
      <div class="card stat"><div class="lbl">Έσοδα − Έξοδα (καθαρά)</div><div class="val"><span class=${tot.income_net - tot.expense_net >= 0 ? "down" : "up"}>${eur(tot.income_net - tot.expense_net, 0)}</span></div></div>
    </div>
    <div class="card"><h2>Ανά κατάστημα · ${periodLabel(selected)}</h2><div class="scroll-x"><table class="tbl">
      <thead><tr><th>Κατάστημα</th><th class="num">Έσοδα</th><th class="num">ΦΠΑ εκροών</th><th class="num">Έξοδα</th><th class="num">ΦΠΑ εισροών</th><th class="num">ΦΠΑ</th><th class="num hide-sm">Αποτέλεσμα</th></tr></thead>
      <tbody>${stores.map((b) => { const x = byB[b]; return html`<tr class="click" onClick=${() => setBranch(b === "none" ? "" : String(b))}>
        <td><b>${bname(meta, b)}</b></td><td class="num">${eur(x.income_net)}</td><td class="num">${eur(x.output_vat)}</td>
        <td class="num">${eur(x.expense_net)}</td><td class="num">${eur(x.input_vat)}</td>
        <td class="num" style="white-space:nowrap"><${VatAmount} v=${x.output_vat - x.input_vat} /></td>
        <td class="num hide-sm"><span class=${x.income_net - x.expense_net >= 0 ? "down" : "up"}>${eur(x.income_net - x.expense_net)}</span></td></tr>`; })}
      <tr><td><b>Σύνολο</b></td><td class="num"><b>${eur(tot.income_net)}</b></td><td class="num"><b>${eur(tot.output_vat)}</b></td><td class="num"><b>${eur(tot.expense_net)}</b></td><td class="num"><b>${eur(tot.input_vat)}</b></td>
        <td class="num" style="white-space:nowrap"><${VatAmount} v=${tot.output_vat - tot.input_vat} /></td><td class="num hide-sm"><b>${eur(tot.income_net - tot.expense_net)}</b></td></tr>
      </tbody></table></div></div>
    ${g !== "year" && html`<div class="card"><h2>Όλο το ${year} ανά ${g === "month" ? "μήνα" : "τρίμηνο"}${branch !== "" ? ` · ${bname(meta, branch)}` : ""}</h2><div class="scroll-x"><table class="tbl">
      <thead><tr><th>Περίοδος</th><th class="num">Έσοδα</th><th class="num">ΦΠΑ εκροών</th><th class="num">Έξοδα</th><th class="num">ΦΠΑ εισροών</th><th class="num">ΦΠΑ</th><th class="num hide-sm">Αποτέλεσμα</th></tr></thead>
      <tbody>${periods.map((k) => { const x = byP[k]; return html`<tr class="click" style=${k === selected ? "background:#f3f1ea" : ""} onClick=${() => setSel(k)}>
        <td><b>${periodLabel(k)}</b></td><td class="num">${eur(x.income_net)}</td><td class="num">${eur(x.output_vat)}</td><td class="num">${eur(x.expense_net)}</td><td class="num">${eur(x.input_vat)}</td>
        <td class="num" style="white-space:nowrap"><${VatAmount} v=${x.output_vat - x.input_vat} /></td><td class="num hide-sm">${eur(x.income_net - x.expense_net)}</td></tr>`; })}
      <tr><td><b>Σύνολο ${year}</b></td><td class="num"><b>${eur(year_t.income_net)}</b></td><td class="num"><b>${eur(year_t.output_vat)}</b></td><td class="num"><b>${eur(year_t.expense_net)}</b></td><td class="num"><b>${eur(year_t.input_vat)}</b></td>
        <td class="num" style="white-space:nowrap"><${VatAmount} v=${year_t.output_vat - year_t.input_vat} /></td><td class="num hide-sm"><b>${eur(year_t.income_net - year_t.expense_net)}</b></td></tr>
      </tbody></table></div></div>`}
    <p class="small muted">Ενδεικτικός υπολογισμός: ΦΠΑ εκροών από τα Ζ, ΦΠΑ εισροών από όλα τα τιμολόγια προμηθευτών (πιστωτικά αφαιρούνται, ακυρωμένα εξαιρούνται). Δεν λαμβάνει υπόψη μη εκπιπτόμενο ΦΠΑ, πωλήσεις με τιμολόγιο, αντίστροφη επιβάρυνση ή πιστωτικό υπόλοιπο προηγούμενων περιόδων — η τελική δήλωση ΦΠΑ γίνεται από τον λογιστή.</p>`}
  </div>`;
}

function Notifications({ refreshMeta }) {
  const d = useLoad(() => q(sb.from("notifications").select("*").order("created_at", { ascending: false }).limit(200)), []);
  async function readAll() {
    await sb.from("notifications").update({ read_at: new Date().toISOString() }).is("read_at", null);
    d.reload(); refreshMeta();
  }
  return html`<div>
    <div class="head"><div><h1>Ειδοποιήσεις</h1><p class="sub">Νέα τιμολόγια και αλλαγές τιμών</p></div><button class="btn ghost" onClick=${readAll}>Σήμανση όλων ως διαβασμένα</button></div>
    <div class="card">${!(d.data ?? []).length ? html`<div class="empty">${d.loading ? "Φόρτωση…" : "Καμία ειδοποίηση."}</div>` : html`<div class="list">${d.data.map((n) => html`
      <a href=${n.invoice_id ? `#/invoice/${n.invoice_id}` : "#/notifications"}>
        <span class=${"dot" + (n.read_at ? " off" : "")}></span>
        <div class="grow"><div class="t">${n.kind === "price_change" ? "📈 " : ""}${n.title}</div><div class="small muted" style="white-space:pre-line">${n.body}</div></div>
        <span class="small muted">${dtt(n.created_at)}</span></a>`)}</div>`}</div></div>`;
}

function urlB64ToUint8(b64) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

function PushSettings({ email }) {
  const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!supported) return;
    navigator.serviceWorker.getRegistration().then((r) => r?.pushManager.getSubscription()).then((s) => setOn(!!s));
  }, []);
  async function enable() {
    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") throw new Error("Δεν δόθηκε άδεια για ειδοποιήσεις");
      const reg = await navigator.serviceWorker.register("sw.js");
      await navigator.serviceWorker.ready;
      const key = await q(sb.rpc("vapid_public_key"));
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlB64ToUint8(key) });
      const j = sub.toJSON();
      const { error } = await sb.from("push_subscriptions").upsert({ endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth, user_email: email }, { onConflict: "endpoint" });
      if (error) throw error;
      setOn(true); toast("Οι ειδοποιήσεις ενεργοποιήθηκαν σε αυτή τη συσκευή");
    } catch (e) { toast(e.message ?? String(e)); }
    setBusy(false);
  }
  async function disable() {
    const reg = await navigator.serviceWorker.getRegistration();
    const s = await reg?.pushManager.getSubscription();
    if (s) { await sb.from("push_subscriptions").delete().eq("endpoint", s.endpoint); await s.unsubscribe(); }
    setOn(false);
  }
  async function test() { const r = await callSync("test_push"); toast(r.sent ? `Στάλθηκε σε ${r.sent} συσκευές` : "Δεν βρέθηκαν συσκευές"); }
  const ios = /iphone|ipad/i.test(navigator.userAgent) && !window.matchMedia("(display-mode: standalone)").matches;
  return html`<div class="card"><h2>Ειδοποιήσεις στο κινητό</h2>
    ${!supported || ios ? html`<p class="small muted">Σε iPhone: άνοιξε την εφαρμογή στο Safari, πάτα <b>Κοινοποίηση → Προσθήκη στην οθόνη Αφετηρίας</b>, άνοιξέ την από το εικονίδιο και έλα ξανά εδώ για να ενεργοποιήσεις τις ειδοποιήσεις.</p>` : html`
    <p class="small muted">Ενεργοποίησε σε κάθε συσκευή που θέλεις να ειδοποιείται (κινητό, υπολογιστής). Θα έρχεται ειδοποίηση για κάθε νέο τιμολόγιο και για αλλαγές τιμών.</p>
    <div class="row">${on ? html`<span class="pill good">Ενεργές σε αυτή τη συσκευή</span><button class="btn sm ghost" onClick=${test}>Δοκιμή</button><button class="btn sm ghost" onClick=${disable}>Απενεργοποίηση</button>`
      : html`<button class="btn" disabled=${busy} onClick=${enable}>🔔 Ενεργοποίηση ειδοποιήσεων</button>`}</div>`}
  </div>`;
}

function RulesCard({ meta, refreshMeta }) {
  const d = useLoad(() => q(sb.from("branch_rules").select("*").not("match_text", "is", null).order("id")), []);
  const [f, setF] = useState({ match_text: "", branch_no: "" });
  async function add(e) {
    e.preventDefault();
    if (!f.match_text.trim() || f.branch_no === "") return toast("Συμπλήρωσε λέξη και κατάστημα");
    const { error } = await sb.from("branch_rules").insert({ match_text: f.match_text.trim(), branch_no: Number(f.branch_no) });
    if (error) return toast(error.message);
    const { data: n } = await sb.rpc("reassign_branches");
    toast(`Ο κανόνας προστέθηκε · ενημερώθηκαν ${n ?? 0} τιμολόγια`);
    setF({ match_text: "", branch_no: "" }); d.reload(); refreshMeta();
  }
  async function del(id) {
    await sb.from("branch_rules").delete().eq("id", id);
    const { data: n } = await sb.rpc("reassign_branches");
    toast(`Διαγράφηκε · ενημερώθηκαν ${n ?? 0} τιμολόγια`); d.reload(); refreshMeta();
  }
  return html`<div class="card"><h2>Κανόνες με λέξη-κλειδί</h2>
    <p class="small muted">Αν η διεύθυνση παραλήπτη ή παράδοσης ενός τιμολογίου περιέχει τη λέξη, πηγαίνει σε αυτό το κατάστημα (π.χ. «ΟΙΑ» → Permanent Oia). Έχουν προτεραιότητα από την προεπιλογή προμηθευτή. Τόνοι και πεζά/κεφαλαία δεν παίζουν ρόλο.</p>
    ${(d.data ?? []).map((r) => html`<div class="row" style="margin-bottom:6px"><span class="pill">${r.match_text}</span> → <b>${bname(meta, r.branch_no)}</b>
      <button class="btn sm ghost" style="margin-left:auto" onClick=${() => del(r.id)}>Διαγραφή</button></div>`)}
    <form class="row" style="margin-top:10px" onSubmit=${add}>
      <input class="input" style="flex:1 1 160px" placeholder="Λέξη, π.χ. ΟΙΑ" value=${f.match_text} onInput=${(e) => setF({ ...f, match_text: e.target.value })} />
      <select class="input" style="flex:1 1 180px" value=${f.branch_no} onChange=${(e) => setF({ ...f, branch_no: e.target.value })}>
        <option value="">Κατάστημα…</option>${meta.branches.map((b) => html`<option value=${b.branch_no}>${b.name}</option>`)}</select>
      <button class="btn">Προσθήκη</button>
    </form>
  </div>`;
}

function Settings({ meta, refreshMeta, email }) {
  const d = useLoad(async () => {
    const [state, creds] = await Promise.all([q(sb.from("sync_state").select("*").single()), q(sb.rpc("mydata_credentials_status"))]);
    return { state, creds };
  }, []);
  const [form, setForm] = useState({ user: "", key: "" });
  const [names, setNames] = useState({});
  useEffect(() => { setNames(Object.fromEntries(meta.branches.map((b) => [b.branch_no, b.name]))); }, [meta.branches]);
  if (d.loading && !d.data) return html`<div class="muted">Φόρτωση…</div>`;
  const { state, creds } = d.data;

  async function saveCreds(e) {
    e.preventDefault();
    if (!form.user || !form.key) return toast("Συμπλήρωσε και τα δύο πεδία");
    const { error } = await sb.rpc("set_mydata_credentials", { p_user_id: form.user.trim(), p_key: form.key.trim() });
    if (error) return toast(error.message);
    setForm({ user: "", key: "" }); toast("Οι κωδικοί αποθηκεύτηκαν"); d.reload();
  }
  async function saveState(patch) {
    const { error } = await sb.from("sync_state").update(patch).eq("id", 1);
    if (error) return toast(error.message);
    toast("Αποθηκεύτηκε"); d.reload();
  }
  async function saveBranches() {
    for (const b of meta.branches) {
      if (names[b.branch_no] !== b.name) await sb.from("branches").update({ name: names[b.branch_no] }).eq("branch_no", b.branch_no);
    }
    toast("Αποθηκεύτηκαν τα ονόματα"); refreshMeta();
  }
  async function addBranch() {
    const no = prompt("Αριθμός εγκατάστασης (όπως στο Taxisnet, π.χ. 1, 2, 3):");
    if (no === null || no === "" || isNaN(Number(no))) return;
    const name = prompt("Όνομα καταστήματος:") || `Υποκατάστημα ${no}`;
    const { error } = await sb.from("branches").insert({ branch_no: Number(no), name });
    if (error) return toast(error.message);
    refreshMeta();
  }

  return html`<div class="stack">
    <div class="head"><div><h1>Ρυθμίσεις</h1><p class="sub">Σύνδεση myDATA, καταστήματα, ειδοποιήσεις</p></div></div>
    <div class="grid g2">
      <form class="card" onSubmit=${saveCreds}><h2>Κωδικοί myDATA (REST API)</h2>
        <p class="small muted">Τους βγάζεις από το myAADE → myDATA → Εγγραφή στο myDATA REST API. Αποθηκεύονται κρυφά στον server και δεν εμφανίζονται ξανά.</p>
        ${creds?.configured ? html`<p><span class="pill good">Ορισμένοι</span> <span class="small muted">χρήστης: ${creds.user_id} · ενημ. ${dtt(creds.updated_at)}</span></p>` : html`<p><span class="pill warn">Δεν έχουν οριστεί</span></p>`}
        <div class="field"><label class="f">Όνομα χρήστη (aade-user-id)</label><input class="input" autocomplete="off" value=${form.user} onInput=${(e) => setForm({ ...form, user: e.target.value })} /></div>
        <div class="field"><label class="f">Κλειδί (subscription key)</label><input class="input" type="password" autocomplete="new-password" value=${form.key} onInput=${(e) => setForm({ ...form, key: e.target.value })} /></div>
        <button class="btn">${creds?.configured ? "Αντικατάσταση κωδικών" : "Αποθήκευση"}</button>
      </form>
      <div class="card"><h2>Συγχρονισμός</h2>
        <div class="field"><label class="f">Περιβάλλον</label>
          <select class="input" value=${state.environment} onChange=${(e) => saveState({ environment: e.target.value })}>
            <option value="production">Παραγωγή (πραγματικά τιμολόγια)</option><option value="dev">Δοκιμαστικό ΑΑΔΕ</option></select></div>
        <div class="field"><label class="f">Κατέβασμα τιμολογίων από ημερομηνία</label>
          <input class="input" type="date" value=${state.start_date} onChange=${(e) => saveState({ start_date: e.target.value })} /></div>
        <div class="field"><label class="f">Ειδοποίηση όταν η τιμή αλλάζει τουλάχιστον (%)</label>
          <input class="input" type="number" min="0" step="0.5" value=${state.price_alert_pct} onChange=${(e) => saveState({ price_alert_pct: Number(e.target.value) })} /></div>
        <p class="small muted">Αυτόματος έλεγχος κάθε 3 λεπτά. Τελευταίος: ${dtt(state.last_run_at)} · επιτυχής: ${dtt(state.last_ok_at)}</p>
        ${state.last_error && html`<div class="notice err small">${state.last_error}</div>`}
      </div>
    </div>
    <div class="card"><div class="spread"><h2>Καταστήματα (εγκαταστάσεις)</h2><button class="btn sm ghost" onClick=${addBranch}>+ Προσθήκη</button></div>
      <p class="small muted">Κάθε τιμολόγιο πηγαίνει στο κατάστημα με βάση τον αριθμό εγκατάστασης που έβαλε ο προμηθευτής (0 = έδρα). Νέοι αριθμοί προστίθενται αυτόματα. Δώσε τους όνομα:</p>
      ${meta.branches.map((b) => html`<div class="row" style="margin-bottom:8px"><span class="pill" style="min-width:44px;text-align:center">#${b.branch_no}</span>
        <input class="input" style="flex:1" value=${names[b.branch_no] ?? ""} onInput=${(e) => setNames({ ...names, [b.branch_no]: e.target.value })} /></div>`)}
      <button class="btn" onClick=${saveBranches}>Αποθήκευση ονομάτων</button>
    </div>
    ${meta.role === "owner" && html`<${UsersCard} meta=${meta} />`}
    <${RulesCard} meta=${meta} refreshMeta=${refreshMeta} />
    ${meta.prices && html`<${PushSettings} email=${email} />`}
    <div class="card"><h2>Λογαριασμός</h2><p class="small muted">Συνδεδεμένος ως ${email}</p><button class="btn ghost" onClick=${() => sb.auth.signOut()}>Αποσύνδεση</button></div>
  </div>`;
}

function Login() {
  const [mode, setMode] = useState("in");
  const [email, setEmail] = useState("");
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault(); setBusy(true); setMsg(null);
    if (mode === "in") {
      const { error } = await sb.auth.signInWithPassword({ email, password: pw });
      if (error) setMsg({ err: true, t: error.message === "Invalid login credentials" ? "Λάθος email ή κωδικός" : error.message });
    } else if (mode === "up") {
      const { error } = await sb.auth.signUp({ email, password: pw, options: { emailRedirectTo: location.origin + location.pathname } });
      setMsg(error ? { err: true, t: error.message } : { t: "Σου στείλαμε email επιβεβαίωσης. Πάτα το link και μετά συνδέσου εδώ." });
    } else {
      const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname + "#/reset" });
      setMsg(error ? { err: true, t: error.message } : { t: "Αν υπάρχει λογαριασμός, θα λάβεις email για νέο κωδικό." });
    }
    setBusy(false);
  }
  return html`<div class="login"><form class="card" onSubmit=${submit}>
    <div class="logo" style="padding:0 0 16px;color:var(--brand)"><img src="icon.svg" width="38" height="38" alt="" /><div>Emfasis<small style="color:var(--muted)">Τιμολόγια Προμηθευτών</small></div></div>
    <h1>${mode === "in" ? "Σύνδεση" : mode === "up" ? "Δημιουργία λογαριασμού" : "Νέος κωδικός"}</h1>
    <p class="sub">${mode === "up" ? "Μόνο εγκεκριμένα email έχουν πρόσβαση στα δεδομένα." : " "}</p>
    <div class="field"><label class="f">Email</label><input class="input" type="email" required value=${email} onInput=${(e) => setEmail(e.target.value)} /></div>
    ${mode !== "reset" && html`<div class="field"><label class="f">Κωδικός</label><input class="input" type="password" required minlength="8" value=${pw} onInput=${(e) => setPw(e.target.value)} /></div>`}
    ${msg && html`<div class=${"notice small" + (msg.err ? " err" : "")} style="margin-bottom:12px">${msg.t}</div>`}
    <button class="btn" style="width:100%;justify-content:center" disabled=${busy}>${mode === "in" ? "Σύνδεση" : mode === "up" ? "Δημιουργία" : "Αποστολή"}</button>
    <p class="small muted" style="margin-top:14px">
      ${mode !== "in" && html`<a href="#" onClick=${(e) => { e.preventDefault(); setMode("in"); }}>Σύνδεση</a> · `}
      ${mode !== "up" && html`<a href="#" onClick=${(e) => { e.preventDefault(); setMode("up"); }}>Πρώτη φορά; Δημιουργία λογαριασμού</a>`}
      ${mode === "in" && html` · <a href="#" onClick=${(e) => { e.preventDefault(); setMode("reset"); }}>Ξέχασα τον κωδικό</a>`}
    </p>
  </form></div>`;
}

function ResetPassword() {
  const [pw, setPw] = useState("");
  async function save(e) {
    e.preventDefault();
    const { error } = await sb.auth.updateUser({ password: pw });
    if (error) return toast(error.message);
    toast("Ο κωδικός άλλαξε"); location.hash = "#/";
  }
  return html`<form class="card" style="max-width:420px" onSubmit=${save}><h2>Νέος κωδικός</h2>
    <div class="field"><input class="input" type="password" minlength="8" required value=${pw} onInput=${(e) => setPw(e.target.value)} /></div><button class="btn">Αποθήκευση</button></form>`;
}

const ROLE_LABEL = { owner: "Ιδιοκτήτης", technician: "Τεχνικός", accounting: "Λογιστήριο", employee: "Υπάλληλος" };
const ROLE_HELP = {
  owner: "Βλέπει και ρυθμίζει τα πάντα.",
  technician: "Τιμολόγια, προμηθευτές, ρυθμίσεις, χωρίς ποσά και τιμές.",
  accounting: "Μόνο τιμολόγια (με ποσά) και ανέβασμα εμπορικής εικόνας.",
  employee: "Μόνο τα τιμολόγια του καταστήματός του, χωρίς ποσά, και φωτογράφιση με το κινητό.",
};

function UsersCard({ meta }) {
  const d = useLoad(() => q(sb.from("members").select("*").order("role").order("email")), []);
  const [f, setF] = useState({ email: "", role: "employee", branch: "", name: "" });
  async function save(e) {
    e.preventDefault();
    const { error } = await sb.rpc("upsert_member", { p_email: f.email, p_role: f.role, p_branch: f.branch === "" ? null : Number(f.branch), p_name: f.name || null });
    if (error) return toast(error.message);
    toast("Αποθηκεύτηκε. Ο χρήστης μπαίνει με «Δημιουργία λογαριασμού» με αυτό το email.");
    setF({ email: "", role: "employee", branch: "", name: "" }); d.reload();
  }
  async function del(email) {
    if (!window.confirm(`Αφαίρεση πρόσβασης για ${email};`)) return;
    const { error } = await sb.rpc("delete_member", { p_email: email });
    if (error) return toast(error.message);
    d.reload();
  }
  const edit = (m) => setF({ email: m.email, role: m.role, branch: m.branch_no ?? "", name: m.display_name ?? "" });
  return html`<div class="card"><h2>Χρήστες & δικαιώματα</h2>
    <div class="scroll-x"><table class="tbl"><thead><tr><th>Email</th><th>Ρόλος</th><th class="hide-sm">Κατάστημα</th><th></th></tr></thead>
    <tbody>${(d.data ?? []).map((m) => html`<tr>
      <td><b>${m.display_name ?? m.email}</b>${m.display_name && html`<div class="small muted">${m.email}</div>`}</td>
      <td><span class="pill">${ROLE_LABEL[m.role] ?? m.role}</span></td>
      <td class="hide-sm">${m.role === "employee" ? bname(meta, m.branch_no) : html`<span class="muted">Όλα</span>`}</td>
      <td class="right" style="white-space:nowrap"><button class="btn sm ghost" onClick=${() => edit(m)}>Αλλαγή</button>
        ${m.email !== meta.access.email && html` <button class="btn sm ghost" onClick=${() => del(m.email)}>Αφαίρεση</button>`}</td></tr>`)}</tbody></table></div>
    <form onSubmit=${save} style="margin-top:14px">
      <div class="grid g2">
        <div class="field"><label class="f">Email</label><input class="input" type="email" required value=${f.email} onInput=${(e) => setF({ ...f, email: e.target.value })} /></div>
        <div class="field"><label class="f">Όνομα (προαιρετικό)</label><input class="input" value=${f.name} onInput=${(e) => setF({ ...f, name: e.target.value })} /></div>
        <div class="field"><label class="f">Ρόλος</label><select class="input" value=${f.role} onChange=${(e) => setF({ ...f, role: e.target.value })}>
          ${Object.entries(ROLE_LABEL).map(([k, l]) => html`<option value=${k}>${l}</option>`)}</select>
          <div class="small muted" style="margin-top:4px">${ROLE_HELP[f.role]}</div></div>
        ${f.role === "employee" && html`<div class="field"><label class="f">Κατάστημα</label><select class="input" required value=${f.branch} onChange=${(e) => setF({ ...f, branch: e.target.value })}>
          <option value="">Διάλεξε…</option>${meta.branches.map((b) => html`<option value=${b.branch_no}>${b.name}</option>`)}</select></div>`}
      </div>
      <button class="btn">Αποθήκευση χρήστη</button>
    </form>
    <p class="small muted">Ο νέος χρήστης ανοίγει την εφαρμογή, πατάει «Πρώτη φορά; Δημιουργία λογαριασμού» με το ίδιο email και βλέπει αυτόματα μόνο όσα επιτρέπει ο ρόλος του.</p>
  </div>`;
}

function UnmatchedDocs({ meta }) {
  const [pick, setPick] = useState({});
  const d = useLoad(async () => {
    const docs = await q(sb.from("invoice_documents").select("*").is("invoice_id", null).order("created_at", { ascending: false }).limit(100));
    const urls = docs.length ? (await sb.storage.from("invoice-docs").createSignedUrls(docs.map((x) => x.storage_path), 3600)).data ?? [] : [];
    const cands = docs.length ? await fetchAll(() => sb.from("v_invoices").select("id,supplier_name,supplier_vat,branch_no,series,aa,issue_date").eq("has_doc", false)
      .gte("issue_date", isoDate(new Date(Date.now() - 120 * 864e5))).order("issue_date", { ascending: false }).order("id")) : [];
    return { docs: docs.map((x, i) => ({ ...x, url: urls[i]?.signedUrl })), cands };
  }, []);
  if (!d.data?.docs.length) return null;
  async function link(doc) {
    const id = Number(pick[doc.id]);
    if (!id) return toast("Διάλεξε τιμολόγιο");
    const { error } = await sb.from("invoice_documents").update({ invoice_id: id }).eq("id", doc.id);
    if (error) return toast(error.message);
    toast("Αντιστοιχίστηκε ✓"); d.reload();
  }
  return html`<div class="card warnbox" style="margin-top:14px"><h2>Φωτογραφίες χωρίς τιμολόγιο (${d.data.docs.length})</h2>
    <p class="small muted">Ανέβηκαν πριν εμφανιστεί το τιμολόγιο στο myDATA. Διάλεξε σε ποιο τιμολόγιο ανήκουν.</p>
    <div class="docs">${d.data.docs.map((x) => html`<div class="doc">
      ${x.mime === "application/pdf" ? html`<a class="pdfthumb" href=${x.url} target="_blank" rel="noopener">📄 PDF</a>` : html`<a href=${x.url} target="_blank" rel="noopener"><img src=${x.url} alt="" loading="lazy" /></a>`}
      <div class="small muted">${bname(meta, x.branch_no)} · ${dtt(x.created_at)} · ${x.uploaded_by ?? ""}</div>
      <select class="input" value=${pick[x.id] ?? ""} onChange=${(e) => setPick({ ...pick, [x.id]: e.target.value })}>
        <option value="">Τιμολόγιο…</option>${d.data.cands.filter((c) => x.branch_no === null || c.branch_no === x.branch_no).map((c) => html`<option value=${c.id}>${dt(c.issue_date)} · ${c.supplier_name ?? c.supplier_vat} · ${c.series ?? ""} ${c.aa ?? ""}</option>`)}
      </select>
      <button class="btn sm" onClick=${() => link(x)}>Αντιστοίχιση</button>
    </div>`)}</div>
  </div>`;
}

const NAV = [
  ["#/", "Αρχική", "⌂"], ["#/invoices", "Τιμολόγια", "🧾"], ["#/capture", "Φωτογράφιση", "📷"], ["#/suppliers", "Προμηθευτές", "🏷"], ["#/assign", "Αντιστοίχιση", "🗂"],
  ["#/products", "Τιμές", "📈"], ["#/z", "Ζ Ταμειακών", "💶"], ["#/vat", "ΦΠΑ", "🧮"], ["#/notifications", "Ειδοποιήσεις", "🔔"], ["#/settings", "Ρυθμίσεις", "⚙"],
];
// ποιος ρόλος βλέπει ποια σελίδα
const ROUTE_ROLES = {
  "": ["owner", "technician"], invoices: ["owner", "technician", "accounting"], invoice: ["owner", "technician", "accounting", "employee"],
  capture: ["owner", "technician", "accounting", "employee"], suppliers: ["owner", "technician"], supplier: ["owner", "technician"], assign: ["owner", "technician"],
  products: ["owner"], product: ["owner"], z: ["owner"], vat: ["owner"], notifications: ["owner", "accounting"], settings: ["owner", "technician"],
  reset: ["owner", "technician", "accounting", "employee"],
};
const HOME = { owner: "#/", technician: "#/", accounting: "#/invoices", employee: "#/capture" };
const canRoute = (role, r) => (ROUTE_ROLES[r ?? ""] ?? []).includes(role);

function App() {
  const [session, setSession] = useState(undefined);
  const [member, setMember] = useState(null);
  const [meta, setMeta] = useState(null);
  const hash = useHash();

  useEffect(() => {
    sb.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: sub } = sb.auth.onAuthStateChange((_e, s) => setSession(s));
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
    return () => sub.subscription.unsubscribe();
  }, []);

  const refreshMeta = useCallback(() => loadMeta().then(setMeta).catch(() => {}), []);
  useEffect(() => {
    if (!session) { setMember(null); setMeta(null); return; }
    sb.rpc("is_member").then(({ data }) => { setMember(!!data); if (data) refreshMeta(); });
  }, [session?.user?.id]);

  useEffect(() => {
    if (!member || !meta?.prices) return;
    const ch = sb.channel("notif").on("postgres_changes", { event: "INSERT", schema: "public", table: "notifications" }, (p) => {
      toast(p.new.title); refreshMeta();
    }).subscribe();
    const t = setInterval(refreshMeta, 60000);
    return () => { sb.removeChannel(ch); clearInterval(t); };
  }, [member, meta?.prices]);

  if (session === undefined) return html`<div class="boot">Φόρτωση…</div>`;
  if (!session) return html`<${Login} />`;
  if (member === false) return html`<div class="login"><div class="card"><h1>Χωρίς πρόσβαση</h1>
    <p class="sub">Ο λογαριασμός ${session.user.email} δεν είναι εγκεκριμένος για αυτή την εφαρμογή.</p>
    <button class="btn ghost" onClick=${() => sb.auth.signOut()}>Αποσύνδεση</button></div></div>`;
  if (!meta) return html`<div class="boot">Φόρτωση…</div>`;

  const [path, qs] = hash.slice(1).split("?");
  const params = new URLSearchParams(qs ?? "");
  const parts = path.split("/").filter(Boolean);
  const props = { meta, refreshMeta, email: session.user.email, params };
  if (!meta.role) return html`<div class="boot">Φόρτωση…</div>`;
  if (!canRoute(meta.role, parts[0])) {
    const home = HOME[meta.role] ?? "#/capture";
    if (location.hash !== home) setTimeout(() => location.replace(home), 0);
    return html`<div class="boot">Φόρτωση…</div>`;
  }
  let page;
  switch (parts[0]) {
    case undefined: page = html`<${Dashboard} ...${props} />`; break;
    case "invoices": page = html`<${Invoices} key=${qs} ...${props} />`; break;
    case "invoice": page = html`<${InvoiceView} id=${Number(parts[1])} ...${props} />`; break;
    case "suppliers": page = html`<${Suppliers} ...${props} />`; break;
    case "supplier": page = html`<${SupplierView} vat=${decodeURIComponent(parts[1])} ...${props} />`; break;
    case "products": page = html`<${Products} ...${props} />`; break;
    case "product": page = html`<${ProductView} id=${Number(parts[1])} ...${props} />`; break;
    case "notifications": page = html`<${Notifications} ...${props} />`; break;
    case "settings": page = html`<${Settings} ...${props} />`; break;
    case "assign": page = html`<${Assign} ...${props} />`; break;
    case "z": page = html`<${ZPage} ...${props} />`; break;
    case "vat": page = html`<${VatPage} ...${props} />`; break;
    case "capture": page = html`<div><${Capture} ...${props} />${meta.role !== "employee" && html`<${UnmatchedDocs} meta=${meta} />`}</div>`; break;
    case "reset": page = html`<${ResetPassword} />`; break;
    default: page = html`<div class="empty">Η σελίδα δεν βρέθηκε.</div>`;
  }
  const active = (href) => href === "#/" ? parts.length === 0 : ("#/" + (parts[0] ?? "")).startsWith(href) && href !== "#/"
    || (href === "#/invoices" && parts[0] === "invoice") || (href === "#/suppliers" && parts[0] === "supplier") || (href === "#/products" && parts[0] === "product");
  const badge = (href) => href === "#/notifications" && meta.unread > 0 ? html`<span class="badge">${meta.unread}</span>` : href === "#/assign" && meta.unassigned > 0 ? html`<span class="badge">${meta.unassigned}</span>` : null;

  return html`<div class="shell">
    <aside class="side">
      <div class="logo"><img src="icon.svg" width="34" height="34" alt="" /><div>Emfasis<small>Τιμολόγια Προμηθευτών</small></div></div>
      <nav class="nav">${NAV.filter(([h]) => canRoute(meta.role, h.slice(2))).map(([href, label, ic]) => html`<a href=${href} class=${active(href) ? "on" : ""}><span>${ic}</span>${label}${badge(href)}</a>`)}</nav>
      <div class="foot">${session.user.email}<br /><span style="opacity:.8">${ROLE_LABEL[meta.role] ?? ""}${meta.role === "employee" ? " · " + bname(meta, meta.access.branch_no) : ""}</span></div>
    </aside>
    <main class="main">${page}</main>
    <nav class="bottom-nav">${NAV.filter(([h]) => h !== "#/assign" && canRoute(meta.role, h.slice(2))).map(([href, label, ic]) => html`<a href=${href} class=${active(href) ? "on" : ""}><span class="ic">${ic}</span>${label === "Ειδοποιήσεις" ? "Ειδοπ." : label === "Προμηθευτές" ? "Προμηθ." : label === "Ζ Ταμειακών" ? "Ζ" : label === "Ρυθμίσεις" ? "Ρυθμ." : label === "Φωτογράφιση" ? "Φωτογρ." : label}${badge(href)}</a>`)}</nav>
  </div>`;
}

render(html`<${App} />`, document.getElementById("app"));
