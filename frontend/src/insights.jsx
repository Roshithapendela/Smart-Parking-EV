import { History } from "./history.jsx";
import React, { lazy, Suspense } from "react";
const Performance = lazy(() => import("./performance.jsx"));
import {
  SquareParking,
  CalendarClock,
  PlugZap,
  ListOrdered,
  Zap,
  ArrowRight,
  Car,
  TriangleAlert,
} from "lucide-react";
import { Table, Badge } from "./ui.jsx";
export const status = (s) =>
  s.maintenance ? "Maintenance" : s.available ? "Available" : "Occupied";
export const date = (seconds) =>
  new Date(seconds * 1000).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
export function Bars({ items }) {
  return items.map(([title, count, total]) => (
    <div className={"bar " + title.split(" ")[0]} key={title}>
      <div className="row">
        {title}
        <b>
          {count} / {total}
        </b>
      </div>
      <progress aria-label={title} value={count} max={total || 1} />
    </div>
  ));
}
export function Overview({ data, admin, go, analytics, demo }) {
  const { slots, chargers, sessions, bookings, waiting } = data;
  const time = Date.now() / 1000;
  const held = new Set(
    bookings
      .filter((b) => b.status === "active" && b.start <= time && time < b.end)
      .map((b) => b.slot),
  );
  const free = (s) => s.available && !held.has(s.id);
  const available = slots.filter(free).length;
  const reserved = slots.filter((s) => s.available && held.has(s.id)).length;
  const ready = chargers.filter((c) => c.available).length;
  const active = sessions.filter((s) => s.status === "active").length;
  const repairs = slots.filter((s) => s.maintenance).length;
  const floors = [...new Set(slots.map((s) => s.floor))].sort((a, b) => a - b);
  const cards = [
    [
      SquareParking,
      admin ? "Total parking slots" : "Available slots",
      admin ? slots.length : available,
      "Parking",
    ],
    [
      CalendarClock,
      "Active reservations",
      bookings.filter((b) => b.status === "active").length,
      "Reservations",
    ],
    [
      PlugZap,
      admin ? "Total EV chargers" : "Available chargers",
      admin ? chargers.length : ready,
      "Charging",
    ],
    [
      ListOrdered,
      admin ? "Waiting requests" : "My waiting requests",
      waiting.length,
      "Queue",
    ],
  ];
  function recent(rows, label) {
    return (
      <Table
        title={label}
        ordered
        rows={[...rows].sort((a, b) => b.start - a.start).slice(0, 5)}
        columns={[
          ["id", "ID"],
          ["slot", "Slot"],
          ["start", "Start", (r) => date(r.start)],
          ["status", "Status", (r) => <Badge value={r.status} />],
        ]}
      />
    );
  }
  return (
    <>
      {!admin && !data.personal && (
        <section className="welcome">
          <h2>Where are you headed?</h2>
          <div className="row">
            <button className="primary" onClick={() => go("Parking")}>
              <SquareParking />
              Find parking
            </button>
            <button onClick={() => go("Charging")}>
              <Zap />
              Find a charger
            </button>
            <button onClick={() => go("Layout")}>
              Explore map <ArrowRight />
            </button>
          </div>
        </section>
      )}
      <div className="metrics">
        {cards.map(([Icon, label, count, target]) => (
          <button key={label} onClick={() => go(target)}>
            <Icon />
            {label}
            <strong>{count}</strong>
          </button>
        ))}
      </div>
      {admin && (
        <div className="split">
          <section className="panel">
            <h3>Parking occupancy</h3>
            <Bars
              items={[
                ["Available slots", available, slots.length],
                [
                  "Occupied",
                  slots.length - available - repairs - reserved - active,
                  slots.length,
                ],
                ["Reserved", reserved, slots.length],
                ["Charging", active, slots.length],
                ["Maintenance", repairs, slots.length],
              ]}
            />
            <button onClick={() => go("Layout")}>
              View parking layout <ArrowRight />
            </button>
          </section>
          <section className="panel">
            <h3>EV utilization</h3>
            <Bars
              items={[
                ["Available chargers", ready, chargers.length],
                ["Active charging sessions", active, chargers.length],
              ]}
            />
            <h3>Available by floor</h3>
            {floors.length ? (
              <Bars
                items={floors.map((f) => {
                  const group = slots.filter((s) => s.floor === f);
                  return [
                    "Floor " + f,
                    group.filter(free).length,
                    group.length,
                  ];
                })}
              />
            ) : (
              <p>Add a slot to see floor availability.</p>
            )}
          </section>
        </div>
      )}
      {admin && (repairs > 0 || waiting.length > 0) && (
        <p className="row panel">
          <TriangleAlert />
          {repairs} slots under maintenance · {waiting.length} requests waiting
        </p>
      )}
      {analytics && admin && (
        <History
          demo={demo}
          waiting={waiting}
          bookings={bookings}
          sessions={sessions}
        />
      )}
      {!analytics && (
        <div className="split">
          {recent(bookings, "Latest reservations by start")}
          {recent(sessions, "Latest charging sessions")}
        </div>
      )}
      {!admin && <p>{active} active charging sessions</p>}
    </>
  );
}
export function Layout({ slots: matches, open }) {
  const [index, setIndex] = React.useState(0);
  const last = Math.max(0, Math.ceil(matches.length / 24) - 1);
  const current = Math.min(last, index);
  const slots = matches.slice(current * 24, current * 24 + 24);
  const floors = [...new Set(slots.map((s) => s.floor))].sort((a, b) => a - b);
  return (
    <section className="panel">
      <h3>Matching spaces</h3>
      {last > 0 && (
        <div className="row">
          <button disabled={!current} onClick={() => setIndex(current - 1)}>
            Previous
          </button>
          {current + 1} / {last + 1}
          <button
            disabled={current === last}
            onClick={() => setIndex(current + 1)}
          >
            Next
          </button>
        </div>
      )}
      {!slots.length && <p>No matching slots.</p>}
      {floors.map((floor) => (
        <section key={floor}>
          <h4>Floor {floor}</h4>
          <div className="bays">
            {slots
              .filter((s) => s.floor === floor)
              .map((s) => (
                <button
                  key={s.id}
                  className={"bay " + status(s)}
                  onClick={() => open(s)}
                >
                  <span>
                    {s.ev && <Zap />}
                    {s.id}
                  </span>
                  {s.maintenance ? (
                    <TriangleAlert />
                  ) : s.available ? (
                    <SquareParking />
                  ) : (
                    <Car />
                  )}
                  <Badge value={status(s)} />
                  {s.rate} paise / hr
                </button>
              ))}
          </div>
        </section>
      ))}
    </section>
  );
}
export function Technical() {
  return (
    <>
      <Suspense fallback={<p role="status">Loading charts…</p>}>
        <Performance />
      </Suspense>
      <section className="panel">
        <h2>Engine indexes</h2>
        <h3>B-Tree · slot IDs</h3>
        <p>
          Exact lookups descend a balanced tree in O(log n). The service checks
          the associated slot record.
        </p>
        <h3>B+ Tree · availability</h3>
        <p>
          Keys combine availability | padded floor | padded hourly paise | slot
          ID. A prefix scan takes O(log n + k) for k index matches. The service
          then verifies records and filters rates. Writes update affected keys.
        </p>
        <h3>Reservations</h3>
        <p>
          The engine checks active bookings and overlapping charging intervals.
          Adjacent bookings can share an end and start time.
        </p>
        <h3>Queue dispatch</h3>
        <p>
          Requests are considered in arrival order. A skipped request keeps its
          place when no compatible charger is free.
        </p>
      </section>
    </>
  );
}
