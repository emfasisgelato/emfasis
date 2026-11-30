// Parsers για myDATA RequestDocs και ηλεκτρονικά τιμολόγια (EN16931 UBL / CII / myDATA)
import { XMLParser } from "npm:fast-xml-parser@4.5.0";

const ARRAY_TAGS = new Set([
  "invoice", "cancelledInvoice", "invoiceDetails", "InvoiceLine", "CreditNoteLine",
  "IncludedSupplyChainTradeLineItem", "taxesTotals", "taxes",
]);

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  removeNSPrefix: true,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  isArray: (name) => ARRAY_TAGS.has(name),
});

export function parseXml(xml: string): any {
  return parser.parse(xml);
}

const txt = (v: any): string | null => {
  if (v === undefined || v === null) return null;
  if (typeof v === "object") return v["#text"] !== undefined ? String(v["#text"]).trim() : null;
  const s = String(v).trim();
  return s === "" ? null : s;
};
const num = (v: any): number | null => {
  const s = txt(v);
  if (s === null) return null;
  const n = Number(s.replace(",", "."));
  return Number.isFinite(n) ? n : null;
};
const attr = (v: any, a: string): string | null =>
  v && typeof v === "object" && v["@_" + a] !== undefined ? String(v["@_" + a]) : null;

export const MYDATA_UNITS: Record<string, string> = {
  "1": "τεμ", "2": "κιλά", "3": "λίτρα", "4": "μέτρα", "5": "τ.μ.", "6": "κ.μ.", "7": "λοιπά",
};
export const UNECE_UNITS: Record<string, string> = {
  C62: "τεμ", H87: "τεμ", EA: "τεμ", PCE: "τεμ", XPP: "τεμ", KGM: "κιλά", GRM: "γρ", LTR: "λίτρα",
  MLT: "ml", MTR: "μέτρα", MTK: "τ.μ.", MTQ: "κ.μ.", XBX: "κιβώτιο", BX: "κιβώτιο", XCT: "χαρτοκιβ.",
  XPK: "συσκ.", PK: "συσκ.", XBO: "φιάλη", XCS: "κιβώτιο", XPA: "πακέτο", XTN: "τενεκές", XBG: "σακί",
};

export interface ParsedLine {
  line_no: number | null;
  item_code: string | null;
  description: string | null;
  quantity: number | null;
  unit: string | null;
  unit_price: number | null;
  net_value: number | null;
  vat_category: string | null;
  vat_amount: number | null;
}

export interface ParsedInvoice {
  mark: string;
  uid: string | null;
  supplier_vat: string;
  supplier_country: string | null;
  supplier_branch: number;
  branch_no: number;
  series: string | null;
  aa: string | null;
  issue_date: string | null;
  inv_type: string | null;
  currency: string | null;
  total_net: number | null;
  total_vat: number | null;
  total_gross: number | null;
  download_url: string | null;
  qr_url: string | null;
  lines: ParsedLine[];
  raw: any;
}

export interface ParsedDocs {
  invoices: ParsedInvoice[];
  cancellations: { invoice_mark: string; cancellation_mark: string | null; date: string | null }[];
  nextPartitionKey: string | null;
  nextRowKey: string | null;
}

export function parseRequestedDocs(xml: string): ParsedDocs {
  const doc = parseXml(xml);
  const root = doc.RequestedDoc ?? doc;
  const invs: any[] = root?.invoicesDoc?.invoice ?? [];
  const invoices: ParsedInvoice[] = invs.map((inv) => {
    const h = inv.invoiceHeader ?? {};
    const s = inv.invoiceSummary ?? {};
    const details: any[] = inv.invoiceDetails ?? [];
    const lines: ParsedLine[] = details.map((d) => {
      const qty = num(d.quantity);
      const net = num(d.netValue);
      return {
        line_no: num(d.lineNumber),
        item_code: txt(d.itemCode),
        description: txt(d.itemDescr),
        quantity: qty,
        unit: d.measurementUnit !== undefined
          ? (txt(d.measurementUnit) === "7" ? txt(d.otherMeasurementUnitTitle) : MYDATA_UNITS[txt(d.measurementUnit) ?? ""] ?? null)
          : null,
        unit_price: qty && net !== null && qty > 0 && net !== 0 ? round(net / qty, 4) : null,
        net_value: net,
        vat_category: txt(d.vatCategory),
        vat_amount: num(d.vatAmount),
      };
    });
    return {
      mark: txt(inv.mark)!,
      uid: txt(inv.uid),
      supplier_vat: txt(inv.issuer?.vatNumber) ?? "",
      supplier_country: txt(inv.issuer?.country),
      supplier_branch: num(inv.issuer?.branch) ?? 0,
      branch_no: num(inv.counterpart?.branch) ?? 0,
      series: txt(h.series),
      aa: txt(h.aa),
      issue_date: txt(h.issueDate),
      inv_type: txt(h.invoiceType),
      currency: txt(h.currency) ?? "EUR",
      total_net: num(s.totalNetValue),
      total_vat: num(s.totalVatAmount),
      total_gross: num(s.totalGrossValue),
      download_url: txt(inv.downloadingInvoiceUrl) ?? txt(h.downloadingInvoiceUrl),
      qr_url: txt(inv.qrCodeUrl),
      lines,
      raw: inv,
    };
  }).filter((i) => i.mark && i.supplier_vat);

  const canc: any[] = root?.cancelledInvoicesDoc?.cancelledInvoice ?? [];
  const cancellations = canc.map((c) => ({
    invoice_mark: txt(c.invoiceMark)!,
    cancellation_mark: txt(c.cancellationMark),
    date: txt(c.cancellationDate),
  })).filter((c) => c.invoice_mark);

  return {
    invoices,
    cancellations,
    nextPartitionKey: txt(root?.continuationToken?.nextPartitionKey) ?? txt(root?.nextPartitionKey),
    nextRowKey: txt(root?.continuationToken?.nextRowKey) ?? txt(root?.nextRowKey),
  };
}

export interface ParsedEInvoice {
  supplier_name: string | null;
  supplier?: SupplierInfo;
  lines: ParsedLine[];
}

export interface SupplierInfo {
  legal_name?: string | null;
  trade_name?: string | null;
  address?: string | null;
  city?: string | null;
  postal_code?: string | null;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
}

function ublSupplier(party: any): SupplierInfo {
  const a = party.PostalAddress ?? {};
  const lines = [txt(a.StreetName), txt(a.BuildingNumber), txt(a.AdditionalStreetName),
    ...([] as any[]).concat(a.AddressLine ?? []).map((l: any) => txt(l?.Line))].filter(Boolean);
  const c = party.Contact ?? {};
  return {
    legal_name: txt(party.PartyLegalEntity?.RegistrationName),
    trade_name: txt(party.PartyName?.Name),
    address: lines.length ? [...new Set(lines)].join(" ") : null,
    city: txt(a.CityName),
    postal_code: txt(a.PostalZone),
    phone: txt(c.Telephone),
    email: txt(c.ElectronicMail),
    website: txt(party.WebsiteURI),
  };
}

/** Αναγνωρίζει UBL (Invoice/CreditNote), CII ή myDATA XML και επιστρέφει γραμμές με είδη. */
export function parseEInvoice(xml: string): ParsedEInvoice | null {
  const doc = parseXml(xml);
  const ubl = doc.Invoice ?? doc.CreditNote;
  if (ubl) {
    const rawLines: any[] = ubl.InvoiceLine ?? ubl.CreditNoteLine ?? [];
    const party = ubl.AccountingSupplierParty?.Party ?? {};
    const supplier_name = txt(party.PartyLegalEntity?.RegistrationName) ??
      txt(party.PartyName?.Name) ?? null;
    const lines = rawLines.map((l): ParsedLine => {
      const qEl = l.InvoicedQuantity ?? l.CreditedQuantity;
      const qty = num(qEl);
      const unitCode = attr(qEl, "unitCode");
      const net = num(l.LineExtensionAmount);
      const price = num(l.Price?.PriceAmount);
      const base = num(l.Price?.BaseQuantity) || 1;
      const item = l.Item ?? {};
      const tax = item.ClassifiedTaxCategory ?? {};
      return {
        line_no: num(l.ID),
        item_code: txt(item.SellersItemIdentification?.ID) ?? txt(item.StandardItemIdentification?.ID) ?? null,
        description: txt(item.Name) ?? txt(item.Description) ?? null,
        quantity: qty,
        unit: unitCode ? (UNECE_UNITS[unitCode] ?? unitCode) : null,
        unit_price: price !== null && price > 0 ? round(price / base, 4) : (qty && qty > 0 && net !== null && net !== 0 ? round(net / qty, 4) : null),
        net_value: net,
        vat_category: txt(tax.Percent) ? `${txt(tax.Percent)}%` : null,
        vat_amount: null,
      };
    });
    return { supplier_name, supplier: ublSupplier(party), lines };
  }
  const cii = doc.CrossIndustryInvoice;
  if (cii) {
    const tx = cii.SupplyChainTradeTransaction ?? {};
    const supplier_name = txt(tx.ApplicableHeaderTradeAgreement?.SellerTradeParty?.Name);
    const items: any[] = tx.IncludedSupplyChainTradeLineItem ?? [];
    const lines = items.map((l): ParsedLine => {
      const prod = l.SpecifiedTradeProduct ?? {};
      const agr = l.SpecifiedLineTradeAgreement ?? {};
      const qEl = l.SpecifiedLineTradeDelivery?.BilledQuantity;
      const qty = num(qEl);
      const unitCode = attr(qEl, "unitCode");
      const priceEl = agr.NetPriceProductTradePrice ?? {};
      const price = num(priceEl.ChargeAmount);
      const base = num(priceEl.BasisQuantity) || 1;
      const net = num(l.SpecifiedLineTradeSettlement?.SpecifiedTradeSettlementLineMonetarySummation?.LineTotalAmount);
      const pct = txt(l.SpecifiedLineTradeSettlement?.ApplicableTradeTax?.RateApplicablePercent);
      return {
        line_no: num(l.AssociatedDocumentLineDocument?.LineID),
        item_code: txt(prod.SellerAssignedID) ?? txt(prod.GlobalID),
        description: txt(prod.Name),
        quantity: qty,
        unit: unitCode ? (UNECE_UNITS[unitCode] ?? unitCode) : null,
        unit_price: price !== null && price > 0 ? round(price / base, 4) : (qty && qty > 0 && net !== null && net !== 0 ? round(net / qty, 4) : null),
        net_value: net,
        vat_category: pct ? `${pct}%` : null,
        vat_amount: null,
      };
    });
    return { supplier_name, lines };
  }
  // myDATA detailed format
  const md = doc.InvoicesDoc?.invoice?.[0] ?? doc.invoice?.[0] ?? doc.AadeBookInvoiceType ?? null;
  if (md) {
    const details: any[] = md.invoiceDetails ?? [];
    const lines = details.map((d): ParsedLine => {
      const qty = num(d.quantity);
      const net = num(d.netValue);
      return {
        line_no: num(d.lineNumber),
        item_code: txt(d.itemCode),
        description: txt(d.itemDescr),
        quantity: qty,
        unit: MYDATA_UNITS[txt(d.measurementUnit) ?? ""] ?? null,
        unit_price: qty && net !== null && qty > 0 && net !== 0 ? round(net / qty, 4) : null,
        net_value: net,
        vat_category: txt(d.vatCategory),
        vat_amount: num(d.vatAmount),
      };
    });
    return { supplier_name: txt(md.issuer?.name), lines };
  }
  return null;
}

export function round(n: number, d: number) {
  const f = 10 ** d;
  return Math.round(n * f) / f;
}

export function normalizeText(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** Κλειδί ταυτοποίησης είδους ανά προμηθευτή: κωδικός αν υπάρχει, αλλιώς κανονικοποιημένη περιγραφή. */
export function matchKey(line: ParsedLine): string | null {
  if (line.item_code && line.item_code.trim()) return "c:" + line.item_code.trim().toUpperCase();
  if (line.description && line.description.trim()) return "d:" + normalizeText(line.description);
  return null;
}

export function fmtDate(d: Date): string {
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getFullYear()}`;
}
