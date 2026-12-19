// Browser-only simulation. No fetch, cookies, credentials or operational records.
import {
  generateDemoData,
  displayState,
  scenarios,
} from "./generateDemoData.js";
const initial = sessionStorage.getItem("pv.mock.scenario");
let data = generateDemoData({
  scenario: scenarios.includes(initial) ? initial : "Normal",
});
const handoff = sessionStorage.getItem("pv.mock.handoff");
sessionStorage.removeItem("pv.mock.handoff");
if (handoff) data = JSON.parse(handoff);
const operator = {
  name: "Demo operator",
  id: "preview",
  email: "preview@example.com",
  role: "ADMIN",
};
const persona = () =>
  data.users.find((u) => u.id === sessionStorage.getItem("pv.mock.persona")) ||
  operator;
export function settings() {
  return {
    scenario: data.scenario,
    scenarios,
    people: [operator, ...data.users],
    user: persona(),
  };
}
export function change(key, value) {
  if (key === "persona")
    sessionStorage.setItem("pv.mock.handoff", JSON.stringify(data));
  sessionStorage.setItem("pv.mock." + key, value);
  location.hash = "/";
  location.reload();
}
function reject(message = "This operation requires the seeded server.") {
  throw Object.assign(Error(message), { status: 409 });
}
export async function mockApi(route, body, method) {
  const url = new URL(route, "https://example.invalid/");
  const path = url.pathname.slice(1),
    q = url.searchParams;
  const user = persona(),
    admin = user.role === "ADMIN";
  const now = Math.floor(Date.now() / 1000);
  const { slots, bookings, chargers, sessions, waiting } = data;
  const own = (r) => admin || r.customer === user.id;
  const find = (rows, id) =>
    rows.find((r) => r.id === id) || reject("Record unavailable");
  const state = (s) => displayState(s, data, now);
  const active = (r) => r.status === "active";
  const free = (c) => c.enabled && state(find(slots, c.slot)) === "Available";
  for (const c of chargers) c.available = free(c);
  const ready = chargers.filter(free);
  const live = sessions.filter((s) => active(s) && own(s));
  if (path === "auth/me") return { user };
  if (path === "auth/logout") return change("persona", data.users[0].id);
  if (path === "state" && admin)
    return { slots, bookings, chargers, sessions, waiting };
  if (path === "experience/layout") {
    const floors = [...new Set(slots.map((s) => s.floor))];
    const floor = Number(q.get("floor")) || 1;
    const rows = slots.filter((s) => s.floor === floor);
    const pages = Math.ceil(rows.length / 12),
      page = Math.min(Number(q.get("page")), pages - 1);
    const counts = {
      Available: 0,
      Occupied: 0,
      Charging: 0,
      Reserved: 0,
      Maintenance: 0,
    };
    for (const s of rows) counts[state(s)]++;
    const bays = rows.slice(page * 12, page * 12 + 12).map((s) => ({
      ...s,
      state: state(s),
      reserved: state(s) === "Reserved",
      stations: chargers.filter((c) => c.slot === s.id),
      reservations: bookings.filter(
        (b) => own(b) && b.slot === s.id && active(b) && b.end > now,
      ),
    }));
    return { bays, counts, floor, floors, page, pages };
  }
  const located = (c) => ({ ...c, floor: find(slots, c.slot).floor });
  if (path === "experience/charging")
    return {
      sessions: live.map((s) => ({
        ...located(s),
        station: find(chargers, s.charger),
      })),
      ready: ready.map(located),
    };
  const matches = (c, r) => c.connector === r.connector && c.power >= r.power;
  if (path === "experience/queue")
    return {
      requests: waiting
        .map((r, i) => ({
          ...r,
          position: i + 1,
          matching: ready.filter((c) => matches(c, r)).length,
        }))
        .filter(own),
      assigned: live,
    };
  const [type, key, action] = path.split("/");
  const id = decodeURIComponent(key || "");
  const customer = admin ? body?.customer : user.id;
  if (method === "GET") {
    if (path === "queue") return waiting.filter(own);
    if (path === "charging/sessions") return sessions.filter(own);
    if (type === "reservations")
      return id ? find(bookings.filter(own), id) : bookings.filter(own);
    if (type === "parking") {
      const rows = slots.filter(
        (s) =>
          (admin || s.available) &&
          (!q.has("id") || s.id === q.get("id")) &&
          (!q.has("floor") || s.floor === Number(q.get("floor"))) &&
          s.rate >= Number(q.get("minRate")) &&
          (!q.has("maxRate") || s.rate <= Number(q.get("maxRate"))) &&
          (!q.has("status") ||
            {
              available: s.available,
              maintenance: s.maintenance,
              occupied: !s.available && !s.maintenance,
              unavailable: !s.available,
            }[q.get("status")]),
      );
      return id ? find(rows, id) : rows;
    }
    if (type === "chargers") {
      const rows = chargers.filter(
        (c) =>
          (admin || free(c)) &&
          (!q.has("connector") || c.connector === q.get("connector")) &&
          (!q.has("available") || String(c.available) === q.get("available")),
      );
      return id ? find(rows, id) : rows;
    }
  }
  const overlap = (r, b) =>
    active(r) && r.slot === b.slot && r.start < b.end && r.end > b.start;
  if (path === "reservations" && body) {
    if (
      !find(slots, body.slot).available ||
      bookings.some((r) => r.id === body.id || overlap(r, body)) ||
      sessions.some((r) => overlap(r, body))
    )
      reject("Reservation conflict");
    bookings.push({ ...body, customer, status: "active" });
    return {};
  }
  if (type === "reservations" && action === "cancel") {
    find(bookings.filter(own), id).status = "cancelled";
    return {};
  }
  if (
    admin &&
    type === "parking" &&
    ["availability", "maintenance"].includes(action)
  ) {
    const s = find(slots, id);
    if (state(s) === "Charging" || state(s) === "Reserved")
      reject("Space in use");
    if (action === "maintenance") {
      s.maintenance = body.enabled;
      s.available = !body.enabled;
    } else s.available = body.available;
    return {};
  }
  if (path === "charging/end" || (admin && path === "charging/release")) {
    const s = find(live, body.id);
    s.status = body.outcome || "completed";
    find(slots, s.slot).available = true;
    return {};
  }
  function allocate(r) {
    const end = now + Math.ceil((r.energy / r.power) * 3600);
    const c = chargers.find(
      (c) =>
        free(c) &&
        matches(c, r) &&
        !bookings.some((b) => overlap(b, { slot: c.slot, start: now, end })),
    );
    if (!c) return false;
    sessions.push({
      ...r,
      start: now,
      end,
      charger: c.id,
      slot: c.slot,
      status: "active",
    });
    find(slots, c.slot).available = false;
    return true;
  }
  if (path === "queue/cancel") {
    waiting.splice(waiting.indexOf(find(waiting.filter(own), body.id)), 1);
    return {};
  }
  if (
    (path === "queue/dispatch" && admin) ||
    path === "charging/allocate" ||
    path === "queue"
  ) {
    if (
      path !== "queue/dispatch" &&
      [...waiting, ...sessions].some((r) => r.id === body.id)
    )
      reject("Duplicate request");
    if (path === "queue") {
      waiting.push({ ...body, customer });
      return {};
    }
    const before = structuredClone(data);
    data.waiting = waiting.filter((r) => !allocate(r));
    if (path === "charging/allocate" && !allocate({ ...body, customer })) {
      data = before;
      reject("No matching station");
    }
    return {};
  }
  reject();
}
