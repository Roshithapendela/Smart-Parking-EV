import PDFDocument from "pdfkit";
import { money } from "./pricing.js";
const safe = (text) => String(text).replace(/[\x00-\x1f\x7f]/g, " ");
export function invoice(res, b) {
  const doc = new PDFDocument({
    size: "A4",
    margin: 0,
    info: { Title: "ParkVolt test invoice PV-" + b.invoice },
  });
  res.set({
    "Content-Type": "application/pdf",
    "Content-Disposition":
      'attachment; filename="ParkVolt-PV-' + b.invoice + '.pdf"',
    "Cache-Control": "private, no-store",
  });
  doc.pipe(res);
  const ink = "#112139",
    green = "#067953",
    muted = "#52637a";
  function line(
    text,
    x,
    y,
    size = 11,
    color = ink,
    bold = false,
    width = 480,
    align = "left",
  ) {
    doc
      .fillColor(color)
      .font(bold ? "Helvetica-Bold" : "Helvetica")
      .fontSize(size)
      .text(safe(text), x, y, {
        width,
        height: size * 1.35,
        ellipsis: true,
        align,
      });
  }
  doc.rect(0, 0, 596, 132).fill(ink);
  line("ParkVolt", 40, 32, 28, "#62efc1", true);
  line("TEST MODE    /    BILLING STATEMENT", 40, 83, 10, "#ffffff", true);
  line("PV-" + b.invoice, 319, 42, 20, "white", true, 230, "right");
  line(
    new Date(b.issued).toISOString().slice(0, 10),
    319,
    83,
    11,
    "white",
    false,
    230,
    "right",
  );
  const car = b.details.vehicle;
  line("BILLED TO", 40, 164, 10, green, true);
  line(b.details.name, 40, 184, 14, ink, true, 244);
  line(b.details.email, 40, 207, 10, muted, false, 248);
  line("VEHICLE", 310, 164, 10, green, true);
  line(
    car ? car.brand + " " + car.model : "No vehicle recorded",
    310,
    184,
    14,
    ink,
    true,
    240,
  );
  line(
    car ? car.registration + " / " + car.colour : "",
    310,
    207,
    10,
    muted,
    false,
    240,
  );
  doc.roundedRect(38, 242, 518, 100, 10).fill("#eef8f5");
  line(
    b.kind === "parking" ? "RESERVED PARKING" : "EV CHARGING   /   TIME TARIFF",
    55,
    257,
    11,
    green,
    true,
  );
  line(b.reference + "   /   " + b.location, 55, 280, 12, ink, true);
  line(
    new Date(Number(b.begins) * 1000).toISOString() +
      "   /   " +
      b.seconds +
      " seconds at " +
      money(b.rate) +
      " per hour",
    55,
    304,
    10,
    muted,
  );
  function row(title, value, y, strong = false) {
    line(title, 42, y, strong ? 15 : 11, ink, strong, 290);
    line(
      value,
      325,
      y,
      strong ? 15 : 11,
      strong ? green : ink,
      true,
      225,
      "right",
    );
  }
  row("Service charge", money(b.subtotal), 378);
  row(
    "Discount (" + b.policy.discount_bps / 100 + "%)",
    "- " + money(b.discount),
    411,
  );
  row("Configured tax (" + b.policy.tax_bps / 100 + "%)", money(b.tax), 444);
  doc.moveTo(42, 473).lineTo(550, 473).strokeColor("#cbd5e1").stroke();
  row(
    b.status === "void" ? "Original total (void)" : "Total",
    money(b.total),
    490,
    true,
  );
  row("Payment status", b.status.toUpperCase(), 546);
  row("Payment reference", b.payment_id || "None", 575);
  row(
    "Refund status",
    b.refund_status +
      (b.refund_status === "none" ? "" : " / " + money(b.refund_due)),
    604,
  );
  row("Refund reference", b.refund_id || "None", 633);
  row(
    "Balance due",
    money(["paid", "void", "free"].includes(b.status) ? 0 : b.total),
    679,
    true,
  );
  line(
    "Stripe test mode only. No real funds transferred.",
    42,
    750,
    11,
    green,
    true,
  );
  line(
    "This sample receipt is not a tax invoice. All amounts in INR.",
    42,
    772,
    10,
    muted,
  );
  doc.end();
}
