import React from "react";
export function History({ bookings, sessions, demo, waiting }) {
  const cells = Array(168).fill(0);
  const days = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const now = Date.now();
  let total = 0;
  for (const rows of [bookings, sessions])
    for (const r of rows) {
      const d = new Date(r.start * 1000);
      if (r.status === "cancelled" || !(d <= now)) continue;
      cells[((d.getDay() + 6) % 7) * 24 + d.getHours()]++;
      total++;
    }
  const peak = Math.max(...cells);
  const label = (i) =>
    days[Math.floor(i / 24)] + " " + (i % 24) + ":00 · " + cells[i] + " starts";
  return (
    <>
      <Trends {...{ bookings, sessions, demo, waiting }} />
      <section className="panel">
        <h3>Peak hours</h3>
        <p>
          Reservation and charging starts through today · Local time ·
          Cancellations excluded
        </p>
        {peak ? (
          <>
            <div
              className="heatScroll"
              tabIndex={0}
              role="region"
              aria-label="Hourly starts by weekday"
            >
              <div className="heat">
                <b />
                {cells.slice(0, 24).map((_, h) => (
                  <b key={h}>{h}</b>
                ))}
                {cells.map((n, i) => (
                  <React.Fragment key={i}>
                    {i % 24 === 0 && <b>{days[i / 24]}</b>}
                    <span
                      role="img"
                      title={label(i)}
                      aria-label={label(i)}
                      style={{ "--intensity": (100 * n) / peak + "%" }}
                    />
                  </React.Fragment>
                ))}
              </div>
            </div>
            <p>
              {total} recorded starts · Peak {label(cells.indexOf(peak))}
            </p>
          </>
        ) : (
          <p>No recorded starts yet.</p>
        )}
      </section>
    </>
  );
}

function Trends({ bookings, sessions, demo, waiting }) {
  const now = Date.now() / 1000;
  const weeks = Array.from({ length: 13 }, (_, i) => ({
    from: now - (13 - i) * 7 * 86400,
    bookings: 0,
    cancelled: 0,
    sessions: 0,
    minutes: 0,
    queued: 0,
  }));
  for (const [type, list] of [
    ["bookings", bookings],
    ["sessions", sessions],
  ])
    for (const r of list) {
      const week = weeks[12 - Math.floor((now - r.start) / 604800)];
      if (!week) continue;
      week[type]++;
      if (type === "bookings" && r.status === "cancelled") week.cancelled++;
      if (type === "sessions") {
        week.minutes += Math.max(0, r.end - r.start) / 60;
        if (r.id.startsWith("TP-QH-") || r.id.startsWith("TP-Q-"))
          week.queued++;
      }
    }
  return (
    <section className="panel">
      <h3>Weekly activity</h3>
      <p>
        Last 13 weeks · {waiting.length} requests waiting now · Charging times
        use scheduled durations
      </p>
      <div className="trendGrid">
        {[
          ["bookings", "Reservations"],
          ["cancelled", "Cancellations"],
          ["sessions", "Charging starts"],
          ["average", "Average minutes"],
          ...(demo ? [["queued", "Seeded queue allocations"]] : []),
        ].map(([key, title]) => {
          const values = weeks.map((w) =>
            key === "average"
              ? Math.round(w.minutes / (w.sessions || 1))
              : w[key],
          );
          const max = Math.max(1, ...values);
          return (
            <div key={key}>
              <b>{title}</b>
              <div className="trend">
                {weeks.map((w, i) => {
                  const label =
                    new Date(w.from * 1000).toLocaleDateString() +
                    " · " +
                    values[i];
                  return (
                    <i
                      role="img"
                      key={i}
                      title={label}
                      aria-label={label}
                      style={{
                        height: Math.max(2, (values[i] / max) * 100) + "%",
                        opacity: values[i] ? 1 : 0.15,
                      }}
                    />
                  );
                })}
              </div>
              <small>Latest week · {values[12]}</small>
            </div>
          );
        })}
      </div>
    </section>
  );
}
