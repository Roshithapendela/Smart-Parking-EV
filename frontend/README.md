# ParkVolt frontend

React and Vite serve both roles using the existing Express API. Follow the [project setup](../README.md) for the integrated build. For local development run npm run dev from frontend with Express on port 3000. Vite proxies /api.

## Structure and design system

| File | Responsibility |
| --- | --- |
| index.html and public/volt.svg | Browser title, brand mark and favicon |
| src/auth.jsx | Session context, hash routes, credentials and access errors |
| src/main.jsx | Role navigation, forms, backend queries, parking, reservation timeline, charging and queue workflows |
| src/ui.jsx | Brand, theme toggle, landing page, native modal and drawer, status badge and sortable paged table |
| src/insights.jsx | Overview, progress bars, schematic layout and index explanations |
| src/styles/dashboard.css | Theme tokens, layout, component states, breakpoints and reduced motion |
| src/charging.jpg | Locally served [vehicle photograph](https://images.unsplash.com/photo-1560958089-b8a1929cea89) |
| screenshots/ | Browser captures from isolated test accounts and records |

Use the CSS variables --bg, --surface, --ink, --muted, --border and --accent. The root data-theme attribute switches light and dark palettes. Only the theme preference is stored locally. Text uses self-hosted Inter and icons use Lucide. Use 4 and 8 pixel spacing increments, 8 pixel control radii and 12 pixel panels. Status labels accompany semantic colors. Native dialogs provide focus containment and Escape. Navigation collapses at 850px. Tables become labeled records at 600px. Sorting and ten-row pagination operate on the current API response. Queue order is preserved.

## Data boundaries

The admin overview and analytics use the current facility snapshot. Customer views load only role-scoped endpoints. The API supplies no coordinates, so layout positions are schematic. Availability describes current state. Reservation intervals are validated on submission. Charging starts on request and the engine selects a compatible unit. Session and queue durations are estimates. Booking times use the browser time zone. Recent bookings are sorted by start time because creation timestamps are unavailable.

Historical trends, battery telemetry, advance charger scheduling, user administration and profile editing require additional APIs. The administrator technical page loads [validated offline measurements](../docs/BENCHMARKS.md) via GET /api/benchmarks. The profile menu shows the current account.

## Verification

Run npm run build in frontend, then npm test in backend. From the repository root run node backend/scripts/browser-smoke.js with Edge installed. Set PARKVOLT_SHOTS to frontend/screenshots to regenerate images. The browser uses an isolated database on loopback. The landing page and overview are captured at 360, 768, 1024, 1440 and 1920 pixels. Additional captures cover the dark layout and the customer home and booking flow.
