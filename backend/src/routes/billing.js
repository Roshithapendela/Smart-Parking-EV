import {recent} from "./security.js";
import { Router } from "express";
import { authenticated, administrator } from "./auth.js";
import { accountTransaction as tx, ServiceError } from "../services/engine.js";
import {
  bill,
  query,
  enabled,
  checkout,
  provider,
  sync,
  refund,
} from "../services/stripe.js";
import { price } from "../services/pricing.js";
import { invoice } from "../services/invoice.js";
import { publish } from "../services/lifecycle.js";

export const billing = Router();
billing.use(authenticated);
function customer(req, res, next) {
  if (req.user.role !== "CUSTOMER")
    throw new ServiceError(403, "Customer access required");
  next();
}
function filters(req) {
  const {
    status = "",
    kind = "",
    from = "",
    to = "",
    search = "",
    page = "0",
    refund = "",
  } = req.query;
  if (
    !["", "parking", "charging"].includes(kind) ||
    ![
      "",
      "active",
      "void",
      "due",
      "paid",
      "failed",
      "pending",
      "free",
      "expired",
      "cancelled",
    ].includes(status) ||
    !["", "none", "pending", "eligible", "processed", "failed"].includes(
      refund,
    ) ||
    typeof search !== "string" ||
    search.length > 120 ||
    typeof page !== "string" ||
    !/^\d{1,6}$/.test(page) ||
    [from, to].some(
      (x) =>
        typeof x !== "string" ||
        (x &&
          (!/^\d{4}-\d\d-\d\d$/.test(x) ||
            !Number.isFinite(Date.parse(x)) ||
            new Date(x).toISOString().slice(0, 10) !== x)),
    ) ||
    (from && to && from > to)
  )
    throw new ServiceError(400, "Invalid billing filters");
  return [
    req.user.role === "CUSTOMER" ? req.user.id : null,
    status,
    kind,
    from || null,
    to || null,
    search,
    refund,
  ];
}
const selected = `WITH activity AS (
 SELECT b.*, a.state AS attempt, CASE WHEN b.status IN ('due','failed') AND a.state IS NOT NULL THEN
 CASE WHEN a.state='creating' THEN 'pending' ELSE a.state END ELSE b.status END AS payment
 FROM parking_bills b LEFT JOIN LATERAL (SELECT state FROM parking_attempts WHERE bill=b.id ORDER BY created DESC LIMIT 1) a ON true
 WHERE ($1::uuid IS NULL OR b.customer=$1) AND ($3='' OR b.kind=$3)
 AND ($4::date IS NULL OR coalesce(b.issued,to_timestamp(b.begins)) >= ($4::date::timestamp AT TIME ZONE 'Asia/Kolkata'))
 AND ($5::date IS NULL OR coalesce(b.issued,to_timestamp(b.begins)) < (($5::date+1)::timestamp AT TIME ZONE 'Asia/Kolkata'))
 AND ($6='' OR strpos(lower('PV-'||b.invoice||' '||b.reference||' '||coalesce(b.payment_id,'')||' '||(b.details->>'name')),lower($6))>0)
 AND ($7='' OR b.refund_status=$7)
 ), filtered AS (SELECT * FROM activity WHERE $2='' OR payment=$2) `;
const fields =
  "id,invoice,kind,reference,location,begins,seconds,rate,policy,subtotal,discount,tax,total,status,payment,attempt,issued,paid_at,payment_id,refund_status,refund_due,refund_id,refund_at,cancelled,details";
billing.get("/", async (req, res) => {
  const args = filters(req);
  const page = Number(req.query.page || 0);
  const rows = await query(
    selected +
      `SELECT ${fields},
 (SELECT jsonb_agg(jsonb_build_object('at',created,'state',state) ORDER BY created DESC) FROM parking_attempts WHERE bill=f.id) AS attempts
 FROM filtered f ORDER BY issued DESC,invoice DESC LIMIT 21 OFFSET $8`,
    [...args, page * 20],
  );
  for (const b of rows)
    if (b.status === "active") {
      b.seconds = String(
        Math.max(0, Math.floor(Date.now() / 1000) - Number(b.begins)),
      );
      [b.subtotal, b.tax, b.total, b.discount] = price(
        b.rate,
        b.seconds,
        b.policy.tax_bps,
        b.policy.discount_bps,
      );
    }
  const [summary] = await query(
    selected +
      `SELECT count(*) records,
 coalesce(sum(total) FILTER(WHERE status='paid'),0) gross,
 coalesce(sum(refund_due) FILTER(WHERE refund_status='processed'),0) refunded,
 coalesce(sum(total) FILTER(WHERE status IN ('due','failed')),0) due,
 coalesce(sum(total) FILTER(WHERE status='paid' AND kind='parking'),0) parking,
 coalesce(sum(total) FILTER(WHERE status='paid' AND kind='charging'),0) charging FROM filtered`,
    args,
  );
  let trends = [],
    policy;
  if (req.user.role === "ADMIN") {
    const period = req.query.period || "day";
    if (!["day", "week", "month"].includes(period))
      throw new ServiceError(400, "Invalid period");
    trends = await query(
      selected +
        `SELECT to_char(date_trunc($8,paid_at AT TIME ZONE 'Asia/Kolkata'),'YYYY-MM-DD') AS day,
 coalesce(sum(total) FILTER(WHERE kind='parking'),0) parking,coalesce(sum(total) FILTER(WHERE kind='charging'),0) charging
 FROM filtered WHERE status='paid' GROUP BY 1 ORDER BY 1 DESC LIMIT 14`,
      [...args, period],
    );
    [policy] = await query("SELECT * FROM parking_billing_policy");
  }
  res.json({
    rows: rows.slice(0, 20),
    more: rows.length > 20,
    summary,
    trends,
    policy,
    enabled: enabled(),
  });
});
billing.put("/policy", administrator, recent, async (req, res) => {
  req.auditId=req.params.id;
  const keys = [
    "ev_hourly",
    "tax_bps",
    "discount_bps",
    "cutoff_minutes",
    "early_bps",
    "late_bps",
  ];
  const args = keys.map((k) => req.body?.[k]);
  if (
    args.some(
      (v, i) =>
        !Number.isInteger(v) ||
        v < 0 ||
        v > [1000000, 10000, 10000, 43200, 10000, 10000][i],
    )
  )
    throw new ServiceError(400, "Invalid tariff or policy");
  await query(
    "UPDATE parking_billing_policy SET " +
      keys.map((k, i) => k + "=$" + (i + 1)).join(","),
    args,
  );
  publish("policy");
  res.json({ ok: true });
});
export function csvCell(value) {
  const text = String(value ?? "").replace(/[\x00-\x1f\x7f]/g, " ");
  return (
    '"' +
    (/^\s*[=+@-]/.test(text) ? "'" : "") +
    text.replaceAll('"', '""') +
    '"'
  );
}
billing.get("/report.csv", administrator, async (req, res) => {
  const args = filters(req);
  const columns = [
    "invoice",
    "kind",
    "reference",
    "issued",
    "payment",
    "total",
    "discount",
    "tax",
    "payment_id",
    "paid_at",
    "refund_status",
    "refund_due",
    "refund_id",
    "refund_at",
  ];
  const data = await query(
    selected +
      "SELECT " +
      columns.join(",") +
      " FROM filtered ORDER BY invoice DESC",
    args,
  );
  res.attachment("ParkVolt-test-INR-paise.csv").type("text/csv");
  res.write(columns.join(",") + "\r\n");
  for (const row of data)
    res.write(
      columns
        .map((k) =>
          csvCell(row[k] instanceof Date ? row[k].toISOString() : row[k]),
        )
        .join(",") + "\r\n",
    );
  res.end();
});
billing.get("/:id/invoice.pdf", async (req, res) => {
  const b = await tx((db) => bill(db, req.params.id, req.user));
  if (!b.issued)
    throw new ServiceError(409, "Invoice available after completion");
  invoice(res, b);
});
billing.post("/:id/checkout", customer, async (req, res) =>
  res.json(await checkout(provider(req), req.user, req.params.id)),
);
billing.post("/:id/refund", administrator, recent, async (req, res) => {
  req.auditId=req.params.id;
  await refund(provider(req), req.user, req.params.id);
  res.json({ ok: true });
});
billing.post("/:id/sync", async (req, res) => {
  await sync(provider(req), req.user, req.params.id);
  res.json({ ok: true });
});
billing.post("/:id/cancel", customer, async (req, res) => {
  await sync(provider(req), req.user, req.params.id, true);
  res.json({ ok: true });
});
