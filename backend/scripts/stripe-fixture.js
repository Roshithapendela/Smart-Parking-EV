import { randomUUID } from "node:crypto";
import Stripe from "stripe";
export function sandbox(app) {
  delete process.env.DATABASE_URL;
  delete process.env.BREVO_API_KEY;
  delete process.env.APP_ORIGIN;
  process.env.STRIPE_SECRET_KEY = "sk_test_" + randomUUID().replaceAll("-", "");
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_" + randomUUID();
  const sdk = new Stripe(process.env.STRIPE_SECRET_KEY);
  const sessions = new Map(),
    refunds = new Map();
  const client = (app.locals.stripeTest = {
    webhooks: sdk.webhooks,
    checkout: {
      sessions: {
        async create(input, opts) {
          const id = "cs_test_" + opts.idempotencyKey;
          if (!sessions.has(id))
            sessions.set(id, {
              ...input,
              id,
              livemode: false,
              amount_total: input.line_items[0].price_data.unit_amount,
              currency: "inr",
              payment_status: "unpaid",
              status: "open",
              url: "https://checkout.stripe.com/test-only",
            });
          return sessions.get(id);
        },
        async retrieve(id) {
          return sessions.get(id);
        },
        async expire(id) {
          sessions.get(id).status = "expired";
        },
      },
    },
    refunds: {
      async create(input, opts) {
        const id = "re_" + opts.idempotencyKey;
        if (!refunds.has(id))
          refunds.set(id, { ...input, id, status: "pending", currency: "inr" });
        return refunds.get(id);
      },
      async retrieve(id) {
        return refunds.get(id);
      },
    },
  });
  function pay(s) {
    s.payment_intent = {
      metadata: s.metadata,
      id: "pi_" + randomUUID(),
      currency: "inr",
      amount_received: s.amount_total,
      livemode: false,
      status: "succeeded",
    };
    s.status = "complete";
    s.payment_status = "paid";
  }
  return { sessions, refunds, client, pay };
}
