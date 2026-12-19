export const scenarios = [
  "Normal",
  "Morning rush",
  "Nearly full",
  "High EV demand",
  "Maintenance",
  "Empty",
];
export const facilityName = "ParkVolt Tech Park";
export const defaults = {
  floors: 5,
  perFloor: 20,
  chargers: 20,
  customers: 50,
  days: 90,
  seed: 42,
};
const pad = (i, n = 3) => String(i).padStart(n, "0");
const names = [
  "Anya",
  "Leo",
  "Maya",
  "Kai",
  "Riya",
  "Sana",
  "Nico",
  "Tara",
  "Ari",
  "Noor",
];
const families = [
  "Vale",
  "Park",
  "Rao",
  "Gray",
  "Lin",
  "Ellis",
  "Bell",
  "Shah",
  "Sen",
  "West",
];
export function generateDemoData(options = {}) {
  const {
    floors,
    perFloor,
    chargers: count,
    customers,
    days,
    seed,
    scenario = "Normal",
    now = Math.floor(Date.now() / 1000),
  } = { ...defaults, ...options };
  const total = floors * perFloor;
  for (const [v, min, max] of [
    [floors, 1, 20],
    [perFloor, 4, 100],
    [count, 1, Math.floor(total / 2)],
    [customers, 10, 500],
    [days, 1, 365],
    [seed, 0, 4294967295],
    [now, 1000000000, 4102444800],
  ])
    if (!Number.isInteger(v) || v < min || v > max)
      throw Error("Invalid demo size, seed or clock");
  if (!scenarios.includes(scenario)) throw Error("Unknown scenario");
  let x = seed;
  const random = (n) => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return Math.floor((x / 4294967296) * n);
  };
  const shuffle = (rows) => {
    for (let i = rows.length - 1; i > 0; i--) {
      const j = random(i + 1);
      [rows[i], rows[j]] = [rows[j], rows[i]];
    }
    return rows;
  };
  const users = Array.from({ length: customers }, (_, i) => ({
    id: "de001000-0000-4000-8000-" + pad(i + 1, 12),
    name:
      names[i % 10] +
      " " +
      families[Math.floor(i / 10) % 10] +
      (i >= 100 ? " " + (1 + Math.floor(i / 100)) : ""),
    email: "pv10.driver" + pad(i + 1) + "@example.com",
    role: "CUSTOMER",
    vehicle: {
      id: "PV-" + pad(1000 + i),
      type: ["Sedan", "SUV", "Hatchback", "Electric"][i % 4],
    },
  }));
  const slots = Array.from({ length: total }, (_, i) => {
    const floor = 1 + (i % floors),
      number = Math.floor(i / floors) + 1;
    return {
      id: "TP" + pad(floor, 2) + "-" + pad(number),
      floor,
      rate: Math.max(100, 350 - 25 * floor) + 25 * random(4),
      ev: i < count,
      available: true,
      maintenance: false,
      row: Math.floor((number - 1) / 6),
      column: (number - 1) % 6,
    };
  });
  const empty = scenario === "Empty";
  const active = empty
    ? 0
    : Math.min(
        customers - 2,
        scenario === "High EV demand" || scenario === "Nearly full"
          ? count
          : Math.ceil(count * 0.6),
      );
  const chargers = slots.slice(0, count).map((s, i) => {
    const [connector, power] = (
      i < active
        ? [
            ["CCS", 60],
            ["Type2", 22],
          ]
        : [
            ["NACS", 75],
            ["CCS2", 50],
          ]
    )[i % 2];
    return {
      id: "TP-EV-" + pad(i + 1, count >= 1000 ? 4 : 3),
      slot: s.id,
      connector,
      power,
      enabled: true,
      available: true,
    };
  });
  const bookings = [],
    sessions = [],
    waiting = [];
  const ordinary = slots.slice(count);
  const reserve = (s, u, start, end, status) => {
    bookings.push({
      id: "TP-R-" + pad(bookings.length + 1, 5),
      slot: s.id,
      customer: u.id,
      start,
      end,
      status,
    });
  };
  const charge = (i, u, start, minutes, status, queued = false) => {
    const c = chargers[i],
      energy = (minutes * c.power) / 60;
    sessions.push({
      id: (queued ? "TP-QH-" : "TP-S-") + pad(sessions.length + 1, 5),
      customer: u.id,
      slot: c.slot,
      charger: c.id,
      start,
      end: start + Math.ceil((energy / c.power) * 3600),
      status,
      connector: c.connector,
      power: c.power,
      energy,
    });
    if (status === "active") {
      c.available = false;
      slots[i].available = false;
    }
  };
  // Local civil days and separate time windows keep each historical resource exclusive.
  const historyStart = new Date(now * 1000);
  historyStart.setHours(0, 0, 0, 0);
  for (let d = days; d > 0 && !empty; d--) {
    const day = new Date(historyStart);
    day.setDate(day.getDate() - d);
    const weekend = [0, 6].includes(day.getDay());
    const clock = (hour) => {
      const t = new Date(day);
      t.setHours(hour, random(30), 0, 0);
      return t.getTime() / 1000;
    };
    const drivers = shuffle([...users]);
    const n = Math.min(
      ordinary.length,
      customers - 3,
      weekend ? 3 : 6 + random(2),
    );
    const group = shuffle([...ordinary]);
    for (let j = 0; j < n; j++) {
      const start = clock(
        weekend ? 10 + random(7) : [7, 8, 9, 16, 17, 18, 8][j],
      );
      reserve(
        group[j],
        drivers[j],
        start,
        start + (1 + random(3)) * 3600,
        random(8) === 0 ? "cancelled" : "completed",
      );
    }
    for (let k = 0; k < (weekend ? 1 : 2 + Number(random(4) !== 0)); k++) {
      const index = sessions.length % count;
      charge(
        index,
        drivers[n + k],
        clock([8, 12, 17][k]),
        20 + random(65),
        "completed",
        sessions.length % 4 === 0,
      );
    }
  }
  const capacity = ordinary.length;
  const repairs = empty
    ? 0
    : Math.min(
        capacity,
        Math.round(total * (scenario === "Maintenance" ? 0.28 : 0.08)),
      );
  const reserved = empty
    ? 0
    : Math.min(
        capacity - repairs,
        Math.round(total * 0.15),
        Math.max(0, customers - active - 1),
      );
  const occupied = empty
    ? 0
    : Math.min(
        capacity - repairs - reserved,
        Math.round(
          total *
            ({ "Morning rush": 0.52, "Nearly full": 0.74 }[scenario] ?? 0.3),
        ),
      );
  // Spread each state across the floors, staggering rows for a less uniform layout.
  const order = Array.from({ length: floors }, (_, i) =>
    shuffle(ordinary.filter((s) => s.floor === i + 1)),
  );
  const spread = [];
  while (spread.length < capacity)
    for (const group of order) if (group.length) spread.push(group.pop());
  spread.slice(0, repairs).forEach((s) => {
    s.maintenance = true;
    s.available = false;
  });
  spread
    .slice(repairs, repairs + reserved)
    .forEach((s, i) =>
      reserve(
        s,
        users[active + i],
        now - 900 - random(900),
        now + 3600 + random(7200),
        "active",
      ),
    );
  spread
    .slice(repairs + reserved, repairs + reserved + occupied)
    .forEach((s) => {
      s.available = false;
    });
  if (!empty)
    spread
      .slice(repairs, repairs + 18)
      .forEach((s, i) =>
        reserve(
          s,
          users[i % customers],
          now + 86400 + i * 3600,
          now + 93600 + i * 3600,
          "active",
        ),
      );
  for (let i = 0; i < active; i++)
    charge(i, users[i], now - 1200 + i * 2, 45 + random(45), "active");
  for (
    let i = 0;
    i <
    Math.min(
      customers - active - reserved,
      empty ? 0 : scenario === "High EV demand" ? 14 : 8,
    );
    i++
  ) {
    const c = chargers[i % active];
    waiting.push({
      id: "TP-Q-" + pad(i + 1),
      customer: users[active + reserved + i].id,
      connector: c.connector,
      power: c.power,
      energy: 12 + random(24),
    });
  }
  return { slots, chargers, bookings, sessions, waiting, users, now, scenario };
}
export function displayState(s, data, now = data.now) {
  if (s.maintenance) return "Maintenance";
  if (data.sessions.some((r) => r.slot === s.id && r.status === "active"))
    return "Charging";
  if (!s.available) return "Occupied";
  if (
    data.bookings.some(
      (r) =>
        r.slot === s.id &&
        r.status === "active" &&
        r.start <= now &&
        now < r.end,
    )
  )
    return "Reserved";
  return "Available";
}
export function summary(data) {
  const states = {
    Available: 0,
    Occupied: 0,
    Reserved: 0,
    Charging: 0,
    Maintenance: 0,
  };
  for (const slot of data.slots) states[displayState(slot, data)]++;
  return {
    states,
    customers: data.users.length,
    chargers: data.chargers.length,
    ready: data.chargers.filter((c) => c.available).length,
    historicalBookings: data.bookings.filter((b) => b.status !== "active")
      .length,
    historicalSessions: data.sessions.filter((s) => s.status !== "active")
      .length,
    waiting: data.waiting.length,
  };
}
