# Customer accounts and My Garage

Install the updated backend dependencies with `npm.cmd --prefix backend ci` and build the worker and frontend as described in the README. Run `npm.cmd --prefix backend run migrate` for an existing installation. Migration 004 adds optional profile fields, vehicles, booking and charging vehicle snapshots, and password reset digests.

## Transactional email

Set EMAIL_PROVIDER=brevo, BREVO_API_KEY, SMTP_FROM (one plain verified sender address) and APP_ORIGIN privately on the backend. Restart after changes. Never put credentials in Vite variables. Brevo uses HTTPS with no SMTP credentials. The original SMTP password reset adapter remains available for installations without Brevo.

Use the exact HTTPS origin without a trailing slash in production. Only local development accepts HTTP on localhost or 127.0.0.1. On Render set NODE_ENV=production and APP_ORIGIN to the actual HTTPS service origin. The server uses Render's PORT and binds to all interfaces only when RENDER=true.

By default only the sender address can receive Brevo mail. To onboard real customers, explicitly add approved addresses to PARKVOLT_EMAIL_ALLOWLIST as a comma-separated list. Never add demo addresses. Demo mode and reserved example/test domains are excluded. An unapproved reset request receives the usual generic answer without sending mail.

Migration 005 adds email state to in-app notifications. Existing records are never mailed retroactively. Reservation confirmations, reminders in the 15-minute window, charging completion and queue assignments are claimed after commit. Pending rows survive restarts. A sleeping service cannot guarantee timed delivery. On wake, stale reminders, cancelled bookings and inactive assignments are skipped. HTTP 429 and server failures retry up to three attempts total. Ambiguous network failures are not retried automatically to avoid duplicate mail. Accepted means the provider accepted the request. Confirm delivery in Brevo's transactional logs.

Run the isolated backend tests with npm test from backend. For an explicitly authorized live test only, node --env-file=.env scripts/check-brevo.js --send-previews sends five labelled previews exclusively to the active verified sender. No reset link is issued.

## Password recovery

The original SMTP adapter requires SMTP_HOST, SMTP_USER, SMTP_PASSWORD and SMTP_FROM with implicit TLS on port 465 and an HTTPS APP_ORIGIN. Password resets use immediate asynchronous delivery and no persistent email queue. A mail failure logs a generic warning. Customers can request another email subject to rate limits.

Links use a random 256-bit value in the URL fragment and expire after 20 minutes. Only the digest is stored. A new request replaces the previous link. Password changes, successful resets and deactivation invalidate sessions and outstanding links. Recovery is for active customers only. Administrators can search all users and change customer status. Disabling access preserves bookings, sessions and queue records under their existing lifecycle rules.

## Vehicles

Registration is normalized per owner. Selecting a saved vehicle is optional. Plug-in vehicles require a matching connector for charging. The booking form displays the preferred floor and charging defaults to the preferred connector unless a station is selected. A vehicle snapshot is saved under the same transaction lock as the C++ command. It survives edits, garage removal and projection recovery. Dispatched queue requests keep their charging request ID. Include public tables and the journal in database backups.

## Isolated checks

Run `npm.cmd --prefix backend test` and `npm.cmd --prefix backend run test:members` after building. The browser suite uses Edge or BROWSER_PATH and an in-memory database. It captures reset delivery in process and saves synthetic screenshots in frontend/screenshots/members.
