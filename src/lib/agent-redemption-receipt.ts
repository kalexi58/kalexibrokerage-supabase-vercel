import { jsPDF } from "jspdf";

export type AgentRedemptionReceipt = {
  receipt_ref: string;
  recipient_name: string;
  recipient_phone: string;
  payment_method: string;
  payment_provider?: string | null;
  destination_account_number: string;
  transaction_id: string;
  external_reference?: string | null;
  finance_payment_ref?: string | null;
  amount: number | string;
  currency: string;
  paid_on: string;
  purpose: string;
};

export function buildAgentRedemptionReceiptPdf(receipt: AgentRedemptionReceipt) {
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const left = 20;
  const right = 190;
  let y = 22;

  pdf.setTextColor(20, 35, 62);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(17);
  pdf.text("KALEXI BROKERAGE LTD", left, y);
  y += 7;
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9);
  pdf.setTextColor(95, 105, 120);
  pdf.text("AGENT REWARD PAYMENT RECEIPT", left, y);
  y += 10;

  pdf.setDrawColor(30, 65, 110);
  pdf.setLineWidth(0.5);
  pdf.line(left, y, right, y);
  y += 10;

  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(11);
  pdf.setTextColor(20, 35, 62);
  pdf.text("RECEIPT REFERENCE", left, y);
  pdf.setFontSize(12);
  pdf.text(receipt.receipt_ref, right, y, { align: "right" });
  y += 12;

  pdf.setFontSize(22);
  pdf.text(`${receipt.currency} ${Number(receipt.amount).toLocaleString("en-UG")}`, left, y);
  y += 12;

  const rows: Array<[string, string]> = [
    ["Recipient", receipt.recipient_name],
    ["Phone", receipt.recipient_phone],
    ["Payment method", receipt.payment_provider || receipt.payment_method],
    ["Account / number paid to", receipt.destination_account_number],
    ["Transaction ID", receipt.transaction_id],
    ["Finance reference", receipt.finance_payment_ref || "Pending finance reference"],
    ["Additional reference", receipt.external_reference || "—"],
    ["Date paid", receipt.paid_on],
    ["Purpose", receipt.purpose],
  ];

  pdf.setFontSize(10);
  for (const [label, value] of rows) {
    const lines = pdf.splitTextToSize(String(value || "—"), 105);
    const height = Math.max(8, lines.length * 5 + 3);
    if (y + height > 260) {
      pdf.addPage();
      y = 22;
    }
    pdf.setFont("helvetica", "bold");
    pdf.setTextColor(95, 105, 120);
    pdf.text(label, left, y);
    pdf.setFont("helvetica", "normal");
    pdf.setTextColor(20, 35, 62);
    pdf.text(lines, 83, y);
    y += height;
    pdf.setDrawColor(225, 229, 235);
    pdf.setLineWidth(0.2);
    pdf.line(left, y - 2, right, y - 2);
  }

  y = Math.min(Math.max(y + 10, 255), 275);
  pdf.setFontSize(8);
  pdf.setTextColor(110, 118, 130);
  pdf.text("This receipt records a payment entered into the Kalexi system. Keep it for your records.", left, y, {
    maxWidth: right - left,
  });
  return pdf;
}

export function downloadAgentRedemptionReceiptPdf(receipt: AgentRedemptionReceipt) {
  buildAgentRedemptionReceiptPdf(receipt).save(`${receipt.receipt_ref}.pdf`);
}

export async function shareAgentRedemptionReceiptPdf(receipt: AgentRedemptionReceipt) {
  const pdf = buildAgentRedemptionReceiptPdf(receipt);
  const file = new File([pdf.output("blob")], `${receipt.receipt_ref}.pdf`, { type: "application/pdf" });
  const text = `Kalexi receipt ${receipt.receipt_ref}. Amount: ${receipt.currency} ${Number(receipt.amount).toLocaleString()} · Transaction ID: ${receipt.transaction_id}`;
  if (navigator.share && navigator.canShare?.({ files: [file] })) {
    await navigator.share({ title: "Kalexi payment receipt", text, files: [file] });
  } else if (navigator.share) {
    await navigator.share({ title: "Kalexi payment receipt", text });
  } else if (navigator.clipboard) {
    await navigator.clipboard.writeText(text);
  }
}
