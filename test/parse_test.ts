import { parseRequestedDocs, parseEInvoice, matchKey } from "../supabase/functions/mydata-sync/parse.ts";

const requested = `<?xml version="1.0" encoding="utf-8"?>
<RequestedDoc xmlns="http://www.aade.gr/myDATA/invoice/v1.0" xmlns:icls="https://www.aade.gr/myDATA/incomeClassificaton/v1.0">
  <continuationToken><nextPartitionKey>P1</nextPartitionKey><nextRowKey>R1</nextRowKey></continuationToken>
  <invoicesDoc>
    <invoice>
      <uid>ABC123</uid>
      <mark>400001234567890</mark>
      <issuer><vatNumber>094014201</vatNumber><country>GR</country><branch>0</branch></issuer>
      <counterpart><vatNumber>999999999</vatNumber><country>GR</country><branch>2</branch></counterpart>
      <invoiceHeader><series>Α</series><aa>1532</aa><issueDate>2026-11-20</issueDate><invoiceType>1.1</invoiceType><currency>EUR</currency></invoiceHeader>
      <invoiceDetails><lineNumber>1</lineNumber><netValue>100.00</netValue><vatCategory>2</vatCategory><vatAmount>13.00</vatAmount></invoiceDetails>
      <invoiceDetails><lineNumber>2</lineNumber><quantity>10</quantity><measurementUnit>2</measurementUnit><netValue>45.50</netValue><vatCategory>2</vatCategory><vatAmount>5.92</vatAmount></invoiceDetails>
      <invoiceSummary><totalNetValue>145.50</totalNetValue><totalVatAmount>18.92</totalVatAmount><totalGrossValue>164.42</totalGrossValue></invoiceSummary>
      <downloadingInvoiceUrl>https://provider.example.gr/einv/ABC123</downloadingInvoiceUrl>
    </invoice>
  </invoicesDoc>
  <cancelledInvoicesDoc><cancelledInvoice><invoiceMark>400001234500000</invoiceMark><cancellationMark>400001234599999</cancellationMark><cancellationDate>2026-11-21</cancellationDate></cancelledInvoice></cancelledInvoicesDoc>
</RequestedDoc>`;

const ubl = `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:ID>Α-1532</cbc:ID>
  <cac:AccountingSupplierParty><cac:Party><cac:PartyLegalEntity><cbc:RegistrationName>ΓΑΛΑΚΤΟΚΟΜΙΚΑ ΑΕ</cbc:RegistrationName></cac:PartyLegalEntity></cac:Party></cac:AccountingSupplierParty>
  <cac:InvoiceLine>
    <cbc:ID>1</cbc:ID><cbc:InvoicedQuantity unitCode="LTR">20</cbc:InvoicedQuantity><cbc:LineExtensionAmount currencyID="EUR">100.00</cbc:LineExtensionAmount>
    <cac:Item><cbc:Name>Κρέμα γάλακτος 35% 1L</cbc:Name><cac:SellersItemIdentification><cbc:ID>KR35</cbc:ID></cac:SellersItemIdentification><cac:ClassifiedTaxCategory><cbc:ID>S</cbc:ID><cbc:Percent>13</cbc:Percent></cac:ClassifiedTaxCategory></cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="EUR">5.00</cbc:PriceAmount></cac:Price>
  </cac:InvoiceLine>
  <cac:InvoiceLine>
    <cbc:ID>2</cbc:ID><cbc:InvoicedQuantity unitCode="KGM">10</cbc:InvoicedQuantity><cbc:LineExtensionAmount currencyID="EUR">45.50</cbc:LineExtensionAmount>
    <cac:Item><cbc:Name>Ζάχαρη  λευκή</cbc:Name></cac:Item>
    <cac:Price><cbc:PriceAmount currencyID="EUR">45.50</cbc:PriceAmount><cbc:BaseQuantity unitCode="KGM">10</cbc:BaseQuantity></cac:Price>
  </cac:InvoiceLine>
</Invoice>`;

const cii = `<?xml version="1.0" encoding="UTF-8"?>
<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100">
 <rsm:SupplyChainTradeTransaction>
  <ram:IncludedSupplyChainTradeLineItem>
   <ram:AssociatedDocumentLineDocument><ram:LineID>1</ram:LineID></ram:AssociatedDocumentLineDocument>
   <ram:SpecifiedTradeProduct><ram:SellerAssignedID>CH01</ram:SellerAssignedID><ram:Name>Σοκολάτα κουβερτούρα</ram:Name></ram:SpecifiedTradeProduct>
   <ram:SpecifiedLineTradeAgreement><ram:NetPriceProductTradePrice><ram:ChargeAmount>12.40</ram:ChargeAmount></ram:NetPriceProductTradePrice></ram:SpecifiedLineTradeAgreement>
   <ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="KGM">5</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>
   <ram:SpecifiedLineTradeSettlement><ram:ApplicableTradeTax><ram:RateApplicablePercent>24</ram:RateApplicablePercent></ram:ApplicableTradeTax><ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>62.00</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation></ram:SpecifiedLineTradeSettlement>
  </ram:IncludedSupplyChainTradeLineItem>
  <ram:ApplicableHeaderTradeAgreement><ram:SellerTradeParty><ram:Name>ΣΟΚΟ ΕΠΕ</ram:Name></ram:SellerTradeParty></ram:ApplicableHeaderTradeAgreement>
 </rsm:SupplyChainTradeTransaction>
</rsm:CrossIndustryInvoice>`;

const d = parseRequestedDocs(requested);
const inv = d.invoices[0];
console.assert(d.invoices.length === 1, "1 invoice");
console.assert(inv.mark === "400001234567890", "mark kept as string");
console.assert(inv.branch_no === 2, "branch from counterpart");
console.assert(inv.supplier_vat === "094014201", "leading zero VAT kept");
console.assert(inv.total_gross === 164.42, "gross");
console.assert(inv.lines.length === 2 && inv.lines[1].unit === "κιλά" && inv.lines[1].unit_price === 4.55, "mydata lines");
console.assert(inv.download_url?.startsWith("https://provider"), "download url");
console.assert(d.cancellations[0].invoice_mark === "400001234500000", "cancellation");
console.assert(d.nextPartitionKey === "P1" && d.nextRowKey === "R1", "paging");

const u = parseEInvoice(ubl)!;
console.assert(u.supplier_name === "ΓΑΛΑΚΤΟΚΟΜΙΚΑ ΑΕ", "ubl supplier");
console.assert(u.lines[0].unit_price === 5 && u.lines[0].unit === "λίτρα" && u.lines[0].item_code === "KR35", "ubl line1");
console.assert(u.lines[1].unit_price === 4.55, "ubl base quantity");
console.assert(matchKey(u.lines[1]) === "d:ζαχαρη λευκη", "normalized key: " + matchKey(u.lines[1]));
console.assert(matchKey(u.lines[0]) === "c:KR35", "code key");

const c = parseEInvoice(cii)!;
console.assert(c.supplier_name === "ΣΟΚΟ ΕΠΕ" && c.lines[0].unit_price === 12.4 && c.lines[0].quantity === 5, "cii");

console.log(JSON.stringify({ inv: { ...inv, raw: undefined }, ubl: u, cii: c }, null, 1).slice(0, 1500));
console.log("ALL CHECKS RAN");
