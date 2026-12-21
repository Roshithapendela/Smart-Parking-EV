import React, { useState, useEffect } from "react";
import {
  ReceiptText,
  PlugZap,
  Download,
  Wallet,
  ArrowUpRight,
  SlidersHorizontal,
  SquareParking,
} from "lucide-react";
import { api } from "./auth.jsx";
import { Modal } from "./ui.jsx";
import "./styles/billing.css";
function money(value) {
  const n = BigInt(value);
  return (
    "₹" +
    (n / 100n).toLocaleString("en-IN") +
    "." +
    String(n % 100n).padStart(2, "0")
  );
}
const date = (value) =>
  new Date(value).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const title = (b) =>
  b.kind === "parking"
    ? "Parking · " + b.location
    : "EV charging · " + b.location;
const options = (arr) =>
  arr.map((value) => <option key={value}>{value}</option>);
function Policy({ policy, save, busy }) {
  return (
    <details className="panel rules">
      <summary>
        <SlidersHorizontal /> Tariffs & cancellation policy
      </summary>
      <p>
        Changes apply to new bookings and charging sessions. 100 basis points =
        1%. Parking uses the space rate at booking.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save(
            Object.fromEntries(
              [...new FormData(e.currentTarget)].map(([key, val]) => [
                key,
                Number(val),
              ]),
            ),
          );
        }}
      >
        <div className="fields">
          {Object.entries({
            ev_hourly: "EV hourly rate · paise",
            tax_bps: "Tax · basis points",
            discount_bps: "Discount · basis points",
            cutoff_minutes: "Early cancellation · minutes before arrival",
            early_bps: "Early refund · basis points",
            late_bps: "Late / no-show refund · basis points",
          }).map(([key, label]) => (
            <label key={key}>
              {label}
              <input
                name={key}
                type="number"
                min="0"
                max={
                  key === "ev_hourly"
                    ? 1000000
                    : key === "cutoff_minutes"
                      ? 43200
                      : 10000
                }
                required
                defaultValue={policy[key]}
              />
            </label>
          ))}
        </div>
        <button disabled={busy}>Save policy</button>
      </form>
    </details>
  );
}
function Revenue({ data, period, set }) {
  const max = Math.max(
    1,
    ...data.trends.map((t) => Number(t.parking) + Number(t.charging)),
  );
  return (
    <section className="panel income">
      <div className="row">
        <h3 className="spacer">Captured payments</h3>
        {["day", "week", "month"].map((k, i) => (
          <button key={k} aria-pressed={period === k} onClick={() => set(k)}>
            {["Daily", "Weekly", "Monthly"][i]}
          </button>
        ))}
      </div>
      <div className="row">
        <span>● Parking {money(data.summary.parking)}</span>
        <span>● EV charging {money(data.summary.charging)}</span>
      </div>
      {!data.trends.length && <p>No captured payments for these filters.</p>}
      {data.trends.map((t) => (
        <div className="incomeBar" key={t.day}>
          <small>{t.day}</small>
          <div>
            <i style={{ width: (100 * Number(t.parking)) / max + "%" }} />
            <i style={{ width: (100 * Number(t.charging)) / max + "%" }} />
          </div>
          <b>{money(BigInt(t.parking) + BigInt(t.charging))}</b>
        </div>
      ))}
      <small>Last 14 periods with payments · India time · Before refunds</small>
    </section>
  );
}
function Details({ b }) {
  const v = b.details.vehicle;
  return (
    <>
      <h3>{title(b)}</h3>
      <p>
        {b.reference} ·{" "}
        {v
          ? [v.brand, v.model, v.registration].join(" ")
          : "No vehicle recorded"}
      </p>
      <p>
        {date(Number(b.begins) * 1000)} · {b.seconds} seconds at {money(b.rate)}
        /hour
      </p>
      <dl>
        {Object.entries({
          "Service charge": money(b.subtotal),
          Discount: "− " + money(b.discount),
          "Configured tax": money(b.tax),
          [b.status === "active" ? "Estimate" : "Total"]: money(b.total),
          Payment: b.payment,
          Reference: b.payment_id || "—",
          "Paid on": b.paid_at ? date(b.paid_at) : "—",
          "Refunded on": b.refund_at ? date(b.refund_at) : "—",
          Refund:
            b.refund_status === "none"
              ? "None"
              : b.refund_status + " · " + money(b.refund_due),
          "Refund ID": b.refund_id || "—",
        }).map(([key, value]) => (
          <React.Fragment key={key}>
            <dt>{key}</dt>
            <dd>{value}</dd>
          </React.Fragment>
        ))}
      </dl>
      {b.kind === "parking" && (
        <p>
          Paid cancellations at least {b.policy.cutoff_minutes} min before
          arrival qualify for {b.policy.early_bps / 100}% back. Later
          cancellations and no-shows qualify for {b.policy.late_bps / 100}%.
          Refunds require provider confirmation.
        </p>
      )}
      {b.attempts?.map((a) => (
        <p key={a.at}>
          {date(a.at)} · Checkout {a.state}
        </p>
      ))}
      {b.issued && (
        <a href={"/api/billing/" + b.id + "/invoice.pdf"}>
          Download test invoice
        </a>
      )}
    </>
  );
}
export function Billing({ admin, revision }) {
  const [checkout,review]=useState(null);
  const [query, filter] = useState(""),
    [period, set] = useState("day"),
    [page, move] = useState(0),
    [version, bump] = useState(0);
  const [data, load] = useState(null),
    [selected, open] = useState(null),
    [error, fail] = useState(""),
    [message, say] = useState(""),
    [busy, wait] = useState(false);
  const refresh = () => bump((v) => v + 1);
  const [showFilters, toggle] = useState(() => window.innerWidth > 740);
  useEffect(() => {
    const bill = sessionStorage.getItem("parkvolt.checkout");
    if (
      !admin &&
      location.hash === "#/billing" &&
      bill &&
      /^[a-f0-9-]{36}$/.test(bill)
    ) {
      sessionStorage.removeItem("parkvolt.checkout");
      act(bill + "/sync");
    }
  }, []);
  useEffect(() => {
    let current = true;
    api("billing?" + query + "&period=" + period + "&page=" + page)
      .then((d) => {
        if (current) load(d);
      })
      .catch((e) => {
        if (current) fail(e.message);
      });
    return () => {
      current = false;
    };
  }, [query, page, revision, period, version]);
  useEffect(() => {
    if (
      data?.rows.some((b) => b.status === "active" || b.payment === "pending")
    ) {
      const timer = setTimeout(refresh, 30000);
      return () => clearTimeout(timer);
    }
  }, [data]);
  async function act(path, body = {}, method = "POST") {
    wait(true);
    fail("");
    say("");
    try {
      const result = await api("billing/" + path, body, method);
      if (result.url) {
        sessionStorage.setItem("parkvolt.checkout", path.split("/")[0]);
        location.assign(result.url);
        return;
      }
      say(
        path === "policy"
          ? "Updated for future visits."
          : "Status refreshed. Check the transaction below.",
      );
    } catch (e) {
      fail(e.message);
    } finally {
      refresh();
      wait(false);
    }
  }
  const s = data?.summary;
  const payment=data?.rows.find(b=>b.id===checkout);
  const detail = data?.rows.find((b) => b.id === selected);
  return (
    <div className="billing">
      {payment&&<Modal title="Review payment" close={()=>review(null)}>
      <div className="payReview"><small>STRIPE CHECKOUT · TEST MODE</small><h2>{money(payment.total)}</h2>
      <p>{title(payment)} · PV-{payment.invoice}</p>
      <p>Use test card details only. Your statement updates after server verification. No real money moves.</p>
      {["due","failed"].includes(payment.status)?<button className="primary" disabled={busy} onClick={()=>{review(null);act(payment.id+"/checkout")}}>Continue to Stripe <ArrowUpRight/></button>:<strong>{payment.payment}</strong>}</div></Modal>}
      {error && <p role="alert">{error}</p>}
      {message && (
        <p role="status" className="success">
          {message}
        </p>
      )}
      {!s ? (
        !error && "Loading transactions…"
      ) : (
        <>
          <section className="cash">
            <div>
              <small>
                <Wallet /> PARKVOLT / TEST MODE
              </small>
              <h2>{admin ? "Net revenue" : "Amount due"}</h2>
              <strong>
                {money(admin ? BigInt(s.gross) - BigInt(s.refunded) : s.due)}
              </strong>
            </div>
            <div>
              <small>{admin ? "Gross revenue" : "Paid"}</small>
              <b>{money(s.gross)}</b>
            </div>
            <div>
              <small>Refunded</small>
              <b>{money(s.refunded)}</b>
            </div>
          </section>
          <small>
            INR · Filtered totals · No real funds move.{" "}
            {data.enabled
              ? "Stripe test checkout"
              : "Stripe test credentials are not configured."}
          </small>
          {admin && (
            <>
              <Revenue data={data} period={period} set={set} />
              <Policy
                policy={data.policy}
                busy={busy}
                save={(body) => act("policy", body, "PUT")}
              />
            </>
          )}
          <section className="panel">
            <div className="row">
              <h3 className="spacer">
                {admin ? "Transactions" : "Billing history"} · {s.records}
              </h3>
              <button
                aria-expanded={showFilters}
                onClick={() => toggle(!showFilters)}
              >
                <SlidersHorizontal />
                Filters
              </button>
              {admin && (
                <a href={"/api/billing/report.csv?" + query}>
                  <Download /> Export CSV
                </a>
              )}
            </div>
            <form
              hidden={!showFilters}
              className="ledgerFilters"
              onSubmit={(e) => {
                e.preventDefault();
                fail("");
                move(0);
                filter(
                  new URLSearchParams(new FormData(e.currentTarget)).toString(),
                );
                refresh();
              }}
            >
              <label>
                Search
                <input
                  name="search"
                  placeholder="Invoice or ID"
                  maxLength={120}
                />
              </label>
              <label>
                Service
                <select name="kind">
                  <option value="">All services</option>
                  {options(["parking", "charging"])}
                </select>
              </label>
              <label>
                Payment
                <select name="status">
                  <option value="">All payments</option>
                  {options([
                    "active",
                    "due",
                    "pending",
                    "failed",
                    "paid",
                    "cancelled",
                    "expired",
                    "void",
                    "free",
                  ])}
                </select>
              </label>
              <label>
                Refund
                <select name="refund">
                  <option value="">All refunds</option>
                  {options([
                    "eligible",
                    "pending",
                    "processed",
                    "failed",
                    "none",
                  ])}
                </select>
              </label>
              <label>
                Issued from
                <input type="date" name="from" />
              </label>
              <label>
                Through
                <input type="date" name="to" />
              </label>
              <button>Apply filters</button>
            </form>
            {!data.rows.length && (
              <p>
                No transactions match. New bookings and charging sessions appear
                here.
              </p>
            )}
            {data.rows.map((b) => {
              const pending = ["pending", "failed", "creating"].includes(
                b.attempt,
              );
              const payable = ["due", "failed"].includes(b.status);
              return (
                <article key={b.id} className="entry">
                  <div className="entryIcon">
                    {b.kind === "parking" ? <SquareParking /> : <PlugZap />}
                  </div>
                  <div className="entryTitle">
                    <strong>{title(b)}</strong>
                    <small>
                      PV-{b.invoice} ·{" "}
                      {b.issued ? date(b.issued) : "Time-based estimate"}
                    </small>
                    {admin && <small>{b.details.name}</small>}
                    {b.refund_status !== "none" && (
                      <small>
                        Refund {b.refund_status} · {money(b.refund_due)}
                      </small>
                    )}
                    {b.payment === "failed" && (
                      <small>Payment failed. Retry this checkout.</small>
                    )}
                  </div>
                  <div>
                    <strong>{money(b.total)}</strong>
                    <small className={"payment " + b.payment}>
                      {b.status === "active" ? "Estimated" : b.payment}
                    </small>
                  </div>
                  <div className="row">
                    <button onClick={() => open(b.id)}>Details</button>
                    {b.issued && (
                      <a
                        aria-label={"Invoice PV-" + b.invoice}
                        href={"/api/billing/" + b.id + "/invoice.pdf"}
                      >
                        <ReceiptText /> PDF
                      </a>
                    )}
                    {!admin && payable && (
                      <button
                        className="primary"
                        disabled={busy || !data.enabled}
                        onClick={() => review(b.id)}
                      >
                        {b.payment === "failed"
                          ? "Retry"
                          : pending
                            ? "Resume"
                            : "Pay"}
                        <ArrowUpRight />
                      </button>
                    )}
                    {pending && b.attempt !== "creating" && (
                      <>
                        <button
                          disabled={busy}
                          onClick={() => act(b.id + "/sync")}
                        >
                          Verify
                        </button>
                        {!admin && (
                          <button
                            disabled={busy}
                            onClick={() => act(b.id + "/cancel")}
                          >
                            Cancel checkout
                          </button>
                        )}
                      </>
                    )}
                    {admin &&
                      ["eligible", "pending"].includes(b.refund_status) && (
                        <button
                          disabled={busy || !data.enabled}
                          onClick={() => {
                            if (
                              b.refund_status === "pending" ||
                              confirm(
                                "Request a Stripe test refund of " +
                                  money(b.refund_due) +
                                  "?",
                              )
                            )
                              act(b.id + "/refund");
                          }}
                        >
                          {b.refund_status === "pending"
                            ? "Check refund"
                            : "Refund"}
                        </button>
                      )}
                  </div>
                </article>
              );
            })}
            <div className="row">
              <button disabled={!page} onClick={() => move(page - 1)}>
                Previous
              </button>
              Page {page + 1}
              <button disabled={!data.more} onClick={() => move(page + 1)}>
                Next
              </button>
            </div>
          </section>
          <small>
            Parking is billed for reserved time. Payment never extends a
            booking. Charging estimates finalize when the session ends.
          </small>
          {detail && (
            <Modal
              title={"Statement PV-" + detail.invoice}
              close={() => open(null)}
            >
              <Details b={detail} />
            </Modal>
          )}
        </>
      )}
    </div>
  );
}
