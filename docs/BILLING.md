# ParkVolt test billing

This feature is for test payments only. PDF statements are sample receipts and contain no tax registration. No historical fees are backfilled. Old records have no reliable rate or policy snapshot. Migration 007 creates parking_billing_policy, parking_bills, parking_attempts and parking_gateway_events. These survive projection rebuilds and must be included with the journal in backups.

## Pricing and lifecycle

All rates are integer INR paise per hour. The former generic cents fields retain their numeric values. Confirm facility rates in Parking management before a test. This is a denomination choice, with no exchange-rate conversion. Parking charges cover reserved time, including early departure. EV charging uses elapsed seconds until release, with explicitly simulated sessions capped at the simulated finish. No energy readings are inferred. Active charging is estimated and becomes payable on completion.

The booking or allocation transaction stores customer and vehicle snapshots, rate, tariff and policy. The calculation rounds to nearest paise, ties up, for the base, discount, tax on discounted value and refund separately. Default EV tariff is INR 60/hour. Default discount and test tax are zero. Administrators can configure future tariffs, tax, discount and cancellation settings in Revenue. The initial policy allows 100% back at least 60 minutes before arrival, otherwise 50%, including no-shows. Cancellation eligibility follows the existing reservation service. Unpaid cancelled or expired bookings are void. Payments captured after voiding qualify for full refunds. Existing unpaid bookings hold a space only under existing reservation rules. Checkout never extends, confirms, cancels or revives occupancy.

## Stripe test setup

Use the backend's ignored environment file. Set STRIPE_SECRET_KEY to a Stripe test secret starting with sk_test_, STRIPE_WEBHOOK_SECRET to the signing secret for the test endpoint and APP_ORIGIN to the exact application origin. HTTPS is required except for local development. Never put keys in frontend variables. Restart the backend. For local testing with Stripe CLI, forward test events using:

    stripe listen --forward-to http://127.0.0.1:3000/api/stripe/webhook

Use the listener's secret locally. Subscribe to checkout.session.completed, checkout.session.async_payment_succeeded, checkout.session.expired, checkout.session.async_payment_failed, payment_intent.payment_failed, refund.created, refund.updated and refund.failed. Test card checkout uses a server-created INR order, one active attempt per invoice and a stable idempotency key. Stripe account currency support and minimum payment amounts still apply.

Use Billing to pay, resume or explicitly cancel an open checkout. Returning to the application triggers a server check. Cancel checkout expires the Stripe session without cancelling parking. Verify refreshes the provider status. The server reads Stripe's current session and PaymentIntent and checks the bill, owner, amount, currency and test mode. Old or duplicate webhook deliveries cannot regress a paid invoice. For an unresolved creation request older than 23 hours, reconcile manually before creating a new attempt. No job collects money in the background.

Refunds require administrator initiation in Revenue. Check refund repeats a pending request with the original idempotency key or retrieves the known refund. Only Stripe's succeeded state marks a refund processed. Failed refunds require operator review. Only refunds requested through ParkVolt carry the required matching metadata. Payment and refund confirmations follow the existing Brevo recipient allowlist. CSV exports are restricted to administrators and use paise. The issue-date filter and payment grouping use India time. Charts group gross collections by payment date, with processed refunds deducted in net totals.

## Tests

Run npm.cmd --prefix backend test and npm.cmd --prefix backend run test:billing after building the worker and frontend. The fixture replaces the SDK network calls in memory and uses Stripe's own webhook signing and verification functions with ephemeral test secrets. Synthetic screenshots and a sample invoice are in frontend/screenshots/billing.
