import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { prepareAccount } from "./accounts.js";
import { applyMigrations } from "./migrations.js";
import { accountTransaction, importDemoCommands, engine } from "./engine.js";

export function commandsFor(data) {
  const rows = [];
  for (const s of data.slots) rows.push(["slot", s.id, s.floor, s.rate, s.ev]);
  for (const c of data.chargers)
    rows.push(
      ["charger", c.id, c.slot, c.connector, c.power],
      ["chargerStatus", c.id, false],
    );
  const events = [];
  for (const b of data.bookings) {
    events.push([b.start, ["book", b.id, b.slot, b.customer, b.start, b.end]]);
    if (b.status !== "active")
      events.push([
        b.end,
        [b.status === "completed" ? "completeBooking" : "cancelBooking", b.id],
      ]);
  }
  // Historical sessions rotate through the fleet. Only the intended station
  // is enabled during each non-overlapping historical charging window.
  for (const s of data.sessions.filter((s) => s.status !== "active")) {
    events.push([s.start, ["chargerStatus", s.charger, true]]);
    if (s.id.startsWith("TP-QH-")) {
      events.push(
        [
          s.start,
          ["enqueue", s.id, s.customer, s.connector, s.power, s.energy],
        ],
        [s.start, ["dispatch", s.start]],
      );
    } else
      events.push([
        s.start,
        ["allocate", s.id, s.customer, s.connector, s.power, s.energy, s.start],
      ]);
    events.push(
      [s.end, ["release", s.id, s.status]],
      [s.end, ["chargerStatus", s.charger, false]],
    );
  }
  for (const [, cmd] of events.sort((a, b) => a[0] - b[0])) rows.push(cmd);
  for (const c of data.chargers) rows.push(["chargerStatus", c.id, true]);
  for (const s of data.slots) {
    if (s.maintenance) rows.push(["maintenance", s.id, true]);
    else if (!s.available && !s.ev) rows.push(["availability", s.id, false]);
  }
  for (const s of data.sessions.filter((s) => s.status === "active"))
    rows.push([
      "allocate",
      s.id,
      s.customer,
      s.connector,
      s.power,
      s.energy,
      s.start,
    ]);
  for (const q of data.waiting)
    rows.push(["enqueue", q.id, q.customer, q.connector, q.power, q.energy]);
  return rows;
}
export function compareDemo(expected, actual) {
  for (const key of ["slots", "chargers", "bookings", "sessions", "waiting"]) {
    const byId = new Map(expected[key].map((r) => [r.id, r]));
    assert.equal(actual[key].length, byId.size, key);
    for (const [index, row] of actual[key].entries()) {
      const e = byId.get(row.id);
      assert.ok(e, key);
      if (key === "waiting") assert.equal(row.id, expected.waiting[index].id);
      for (const [k, value] of Object.entries(row))
        assert.equal(value, k==="checked_in" ? (e[k]??false) : e[k], key + " " + row.id + " " + k);
    }
  }
}

import {seedGarages} from "./seedGarages.js";
export async function seedDemo(data, password, database, append=false) {
  if (
    !append && process.env.DATABASE_URL &&
    (!database ||
      process.env.DATABASE_URL !== process.env.PARKVOLT_DEMO_DATABASE_URL ||
      process.env.PARKVOLT_ISOLATED_DEMO !== "yes")
  )
    throw Error("Unverified database");
  if(append && process.env.DATABASE_URL && (!database || new URL(process.env.DATABASE_URL).pathname!=="/"+database))throw Error("Database mismatch");
  const commands = commandsFor(data);
  return accountTransaction(async (db) => {
    if (process.env.DATABASE_URL) {
      const {
        rows: [target],
      } = await db.query("SELECT current_database() AS name");
      if (target.name !== database) throw Error("Unexpected database");
      await db.query("SELECT pg_advisory_xact_lock(58792133)");
    }
    await applyMigrations(db);
    const {
      rows: [status],
    } = await db.query(
      `SELECT
 EXISTS(SELECT FROM parking_engine_events) AS journal,
 EXISTS(SELECT FROM parking_users WHERE id=$1 AND email=$2) AS marker,
 EXISTS(SELECT FROM parking_users) OR EXISTS(SELECT FROM parkvolt.parking_slots)
 OR EXISTS(SELECT FROM parkvolt.waiting_queue) OR EXISTS(SELECT FROM parkvolt.charging_sessions) AS occupied`,
      [data.users[0].id, data.users[0].email],
    );
    if (status.journal && status.marker) {
      if(append){
        const existing=await db.query("SELECT id FROM parking_users WHERE id=ANY($1::uuid[])",[data.users.map(u=>u.id)]);
        assert.equal(existing.rows.length,data.users.length);
      }
      return false;
    }
    if (!append && (status.journal || status.occupied))
      throw Error("Target contains existing records");
    const accounts = [];
    for (const [i, u] of data.users.entries()) {
      const prepared = await prepareAccount({
        ...u,
        password:
          i === 0 && password ? password : randomBytes(32).toString("hex"),
      });
      accounts.push({ id: u.id, ...prepared });
    }
    await db.query(
      `INSERT INTO parking_users(id,name,email,password_hash,role)
 SELECT id,name,email,encoded,'CUSTOMER' FROM jsonb_to_recordset($1) AS a(id uuid,name text,email text,encoded text)`,
      [JSON.stringify(accounts)],
    );
    await seedGarages(db,data.users,true);
    await importDemoCommands(db,commands,(state,prior)=>{
      if(!append)return compareDemo(data,state);
      const additions={};
      for(const key of Object.keys(state)){
        const old=new Map(prior[key].map(r=>[r.id,r]));
        const retained=state[key].filter(r=>old.has(r.id));
        assert.deepEqual(new Map(retained.map(r=>[r.id,r])),old);
        additions[key]=state[key].filter(r=>!old.has(r.id));
      }
      compareDemo(data,additions);
      return additions;
    },append);
    await db.query("INSERT INTO parkvolt.simulated_requests(id,customer) SELECT id,customer FROM jsonb_to_recordset($1) AS r(id text,customer text)",
      [JSON.stringify([...data.sessions.filter(r=>r.status==="active"),...data.waiting])]);
    return true;
  });
}
export async function verifyRecovery(expected) {
  const state = await engine("state");
  if (expected) compareDemo(expected, state);
  await engine("getIndexCheck");
  for (const s of state.slots)
    assert.deepEqual((await engine("getSlot", [s.id])).slots, [s]);
  for (const avail of [true, false]) {
    const indexed = (
      await engine("getSlots", [
        "",
        avail ? "available" : "unavailable",
        "",
        "",
        "",
      ])
    ).slots;
    assert.deepEqual(
      indexed.map((s) => s.id).sort(),
      state.slots
        .filter((s) => s.available === avail)
        .map((s) => s.id)
        .sort(),
    );
  }
  await accountTransaction(async (db) => {
    for (const [table, key] of Object.entries({
      parking_slots: "slots",
      chargers: "chargers",
      reservations: "bookings",
      charging_sessions: "sessions",
      waiting_queue: "waiting",
    })) {
      const { rows } = await db.query(
        "SELECT to_jsonb(t) AS record FROM parkvolt." +
          table +
          " t" +
          (key === "waiting" ? " ORDER BY position" : ""),
      );
      const records = rows.map(({ record }) => record);
      if (key === "waiting")
        records.forEach((r, i) => {
          assert.equal(r.position, i + 1);
          delete r.position;
        });
      assert.deepEqual(
        new Map(records.map((r) => [r.id, r])),
        new Map(state[key].map((r) => [r.id, r])),
      );
    }
  });
  return state;
}
