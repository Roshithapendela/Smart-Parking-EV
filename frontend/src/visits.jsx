import React, { useState, useEffect, useRef } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  CalendarDays,
  ChevronRight,
  ChevronLeft,
  MapPin,
  QrCode,
  Plus,
} from "lucide-react";
import { api } from "./auth.jsx";
import { Modal } from "./ui.jsx";
import "./styles/visits.css";

const dateKey = (d) =>
  [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
const dateAt = (key) => new Date(key + "T00:00");
const add = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const stamp = (d) => Math.floor(+d / 1000);
const when = (n) =>
  new Date(n * 1000).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
const time = (d) => dateKey(d) + "T" + d.toTimeString().slice(0, 5);
const label = (v) =>
  v ? [v.brand, v.model, v.registration].join(" · ") : "No saved vehicle";
const state = (b) =>
  b.status === "active"
    ? b.checked_in
      ? "Checked in"
      : "Confirmed"
    : b.status;
function useRead(path, version) {
  const [result, set] = useState({});
  useEffect(() => {
    let live = true;
    if (path)
      api(path)
        .then((data) => {
          if (live) set({ path, data });
        })
        .catch((e) => {
          if (live) set({ path, error: e.message });
        });
    return () => {
      live = false;
    };
  }, [path, version]);
  return path === result.path ? result : {};
}

function Pass({ booking }) {
  const [pass, set] = useState(null),
    [error, fail] = useState("");
  useEffect(() => {
    let live = true;
    api("passes", { id: booking.id })
      .then((p) => {
        if (live) set(p);
      })
      .catch((e) => {
        if (live) fail(e.message);
      });
    return () => {
      live = false;
    };
  }, [booking.id, booking.checked_in]);
  if (error) return <p role="alert">{error}</p>;
  if (!pass) return <p role="status">Preparing pass…</p>;
  return (
    <section className="ticket">
      <small>PARKVOLT / {pass.checkout ? "CHECK OUT" : "CHECK IN"}</small>
      <h2>Space {booking.slot}</h2>
      <p>
        {when(booking.start)} – {when(booking.end)}
      </p>
      <QRCodeSVG
        value={pass.token}
        size={202}
        marginSize={4}
        level="M"
        title="Single-use parking pass"
      />
      <p>{label(booking.vehicle)}</p>
      <button
        onClick={() =>
          navigator.clipboard
            .writeText(pass.token)
            .catch(() => fail("Clipboard unavailable"))
        }
      >
        Copy pass code
      </button>
      <p>
        Present only to the attendant. Opening another pass replaces this one.
      </p>
    </section>
  );
}

import {CameraReader} from "./camera.jsx";
function Verifier({ refresh }) {
  const [token, set] = useState(""),
    [busy, wait] = useState(false),
    [message, say] = useState(""),
    [error, fail] = useState("");
  async function decode(e) {
    const file = e.target.files[0];
    if (!file) return;
    e.target.value = "";
    set("");
    say("");
    fail("");
    wait(true);
    try {
      if (!file.type.startsWith("image/") || file.size > 8000000) throw Error();
      const image = await createImageBitmap(file);
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, 1500 / Math.max(image.width, image.height));
      canvas.width = image.width * scale;
      canvas.height = image.height * scale;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      image.close();
      const { data, width, height } = ctx.getImageData(
        0,
        0,
        canvas.width,
        canvas.height,
      );
      const qr = (await import("jsqr")).default(data, width, height);
      if (!/^[a-f0-9]{64}$/.test(qr?.data)) throw Error();
      set(qr.data);
      say("Pass scanned. Choose the gate action.");
    } catch {
      fail("Use a clear QR image under 8 MB.");
    } finally {
      wait(false);
    }
  }
  async function verify(checkout) {
    wait(true);
    fail("");
    say("");
    try {
      const r = await api("passes/verify", { token, checkout });
      set("");
      say(r.id + (checkout ? " checked out" : " checked in"));
      refresh();
    } catch (e) {
      fail(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <section className="panel">
      <h3>
        <QrCode /> Gate verification
      </h3>
      <CameraReader paused={busy||!!token} onCode={value=>{fail("");say("");set(value)}}/>
      <div className="row">
        {token&&<button disabled={busy} onClick={()=>{set("");fail("");say("")}}>Clear pass</button>}
        <label>
          Scan QR image
          <input
            type="file"
            accept="image/*"
            capture="environment"
            disabled={busy}
            onChange={decode}
          />
        </label>
        <label>
          Pass code
          <input
            type="password"
            autoComplete="off"
            value={token}
            onChange={(e) => set(e.target.value.trim())}
          />
        </label>
        {[false, true].map((out) => (
          <button
            key={String(out)}
            disabled={busy || !token}
            onClick={() => verify(out)}
          >
            {out ? "Verify check-out" : "Verify check-in"}
          </button>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      <p role="status">{message}</p>
    </section>
  );
}

const steps = ["Date & time", "Vehicle", "Floor", "Space", "Review"];
function formatEstimate(seconds,rate){
  const paise=(BigInt(seconds)*BigInt(rate)+1800n)/3600n;
  return String(paise/100n)+"."+String(paise%100n).padStart(2,"0");
}
function Booking({ day, floors, filter, done, revision }) {
  const initial = new Date(
    Math.max(+dateAt(day) + 9 * 3600000, Date.now() + 60000),
  );
  const [start, A] = useState(time(initial)),
    [end, B] = useState(time(new Date(+initial + 3600000)));
  const [step, next] = useState(0),
    [vehicle, pick] = useState(""),
    [floor, level] = useState(filter || String(floors[0] ?? "")),
    [space, select] = useState(null);
  const [page, move] = useState(0),
    [busy, wait] = useState(false),
    [error, fail] = useState("");
  const { data: cars, error: problem } = useRead("vehicles");
  const car = vehicle ? cars?.find(c=>c.id===vehicle) : cars?.find(c=>c.is_default);
  const args = {
    start: stamp(new Date(start)),
    end: stamp(new Date(end)),
    floor,
    page,
  };
  const valid =
    args.end > args.start && args.start >= Math.floor(Date.now() / 60000) * 60;
  const path = "availability?" + new URLSearchParams(args);
  const { data: spaces, error: issue } = useRead(
    step === 3 ? path : null,
    revision,
  );
  const allowed = [
    valid,
    !!car,
    floor !== "",
    spaces?.some((s) => s.id === space?.id),
    valid,
  ][step];
  async function submit() {
    fail("");
    if (step < 4) {
      next(step + 1);
      return;
    }
    wait(true);
    try {
      const fresh = (await api(path)).find((s) => s.id === space.id);
      if (!fresh || fresh.rate !== space.rate) {
        next(3);
        select(null);
        throw Error("Availability or price changed. Select a space again.");
      }
      const booking = {
        id: "PV-" + crypto.randomUUID(),
        start: args.start,
        end: args.end,
        vehicleId: car.id,
        slot: space.id,
        expectedFloor: Number(floor),
        expectedRate: space.rate,
      };
      await api("reservations", booking);
      done({ ...booking, vehicle: car, status: "active" });
    } catch (e) {
      fail(e.message);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="planner">
      <small>STEP {step + 1} OF 5</small>
      <progress max="5" value={step + 1} />
      <h2>{steps[step]}</h2>
      {step === 0 && (
        <>
          <label>
            Arrival
            <input
              type="datetime-local"
              value={start}
              onChange={(e) => A(e.target.value)}
            />
          </label>
          <label>
            Departure
            <input
              type="datetime-local"
              value={end}
              onChange={(e) => B(e.target.value)}
            />
          </label>
          {!valid && <p>Choose a future arrival before departure.</p>}
        </>
      )}
      {step === 1 &&
        (!cars ? (
          <p>{problem || "Loading garage…"}</p>
        ) : !cars.length ? (
          <p>Add a vehicle in My Garage first.</p>
        ) : (
          cars.map((c) => (
            <button
              key={c.id}
              aria-pressed={car?.id === c.id}
              onClick={() => pick(c.id)}
            >
              {label(c)} · {c.colour}
            </button>
          ))
        ))}
      {step === 2 && (
        <label>
          Choose floor
          <select
            value={floor}
            onChange={(e) => {
              level(e.target.value);
              move(0);
              select(null);
            }}
          >
            {floors.map((f) => (
              <option key={f} value={f}>
                Floor {f}
              </option>
            ))}
          </select>
        </label>
      )}
      {step === 3 && (
        <>
          {!spaces ? (
            <p>{issue || "Checking availability…"}</p>
          ) : (
            <>
              <div className="choices">
                {spaces.slice(0, 24).map((s) => (
                  <button
                    key={s.id}
                    aria-pressed={space?.id === s.id}
                    onClick={() => select(s)}
                  >
                    {s.id} · INR {(s.rate / 100).toFixed(2)}/hr {s.ev ? "EV" : ""}
                  </button>
                ))}
              </div>
              {!spaces.length && "No spaces for this interval."}
              <div className="row">
                {page > 0 && (
                  <button onClick={() => move(page - 1)}>
                    Previous spaces
                  </button>
                )}
                {spaces.length > 24 && (
                  <button onClick={() => move(page + 1)}>More spaces</button>
                )}
              </div>
            </>
          )}
        </>
      )}
      {step === 4 && (
        <section className="review">
          <h3>
            Floor {floor} · {space.id}
          </h3>
          <p>{label(car)}</p>
          <p>
            {when(args.start)} – {when(args.end)}
          </p>
          <b>
            Base estimate (INR) ·{" "}
            {formatEstimate(args.end-args.start,space.rate)}
          </b>
        </section>
      )}
      {error && <p role="alert">{error}</p>}
      <div className="row">
        {step > 0 && (
          <button
            disabled={busy}
            onClick={() => {
              next(step - 1);
              fail("");
            }}
          >
            Back
          </button>
        )}
        <button
          className="primary"
          disabled={busy || !allowed}
          onClick={submit}
        >
          {busy
            ? "Confirming…"
            : step === 4
              ? "Confirm reservation"
              : "Continue"}
        </button>
      </div>
    </div>
  );
}

export function Calendar({ admin, revision, refresh, run }) {
  const [mode, view] = useState("Month"),
    [day, choose] = useState(dateKey(new Date())),
    [floor, level] = useState("");
  const [modal, open] = useState(null);
  const d = dateAt(day),
    month = mode === "Month",
    week = mode === "Week";
  const first = month ? new Date(d.getFullYear(), d.getMonth(), 1) : d;
  const start =
    mode === "Day" ? first : add(first, -((first.getDay() + 6) % 7));
  const count = month ? 42 : week ? 7 : 1;
  const { data, error } = useRead(
    "calendar?" +
      new URLSearchParams({
        from: stamp(start),
        to: stamp(add(start, count)),
        ...(floor ? { floor } : {}),
      }),
    revision,
  );
  const rows = data?.bookings || [];
  function shift(n) {
    choose(
      dateKey(
        month
          ? new Date(d.getFullYear(), d.getMonth() + n, 1)
          : add(d, n * count),
      ),
    );
  }
  const agenda = rows.filter(
    (b) => b.start < stamp(add(d, 1)) && b.end > stamp(d),
  );
  const current = modal?.id && rows.find((r) => r.id === modal.id);
  return (
    <div className="visits">
      {admin && <Verifier refresh={refresh} />}
      <div className="panel">
        <div className="row">
          <button aria-label="Earlier" onClick={() => shift(-1)}>
            <ChevronLeft />
          </button>
          <h2>{d.toLocaleString([], { month: "long", year: "numeric" })}</h2>
          <button aria-label="Later" onClick={() => shift(1)}>
            <ChevronRight />
          </button>
          <button onClick={() => choose(dateKey(new Date()))}>Today</button>
          {!admin && (
            <button
              className="primary"
              disabled={!data?.floors.length}
              onClick={() => open("book")}
            >
              <Plus />
              New reservation
            </button>
          )}
        </div>
        <div className="row period">
          {["Month", "Week", "Day"].map((x) => (
            <button key={x} onClick={() => view(x)} aria-pressed={mode === x}>
              {x}
            </button>
          ))}
          <input
            aria-label="Visit date"
            type="date"
            value={day}
            onChange={(e) => {
              if (e.target.value) choose(e.target.value);
            }}
          />
          <select
            aria-label="Calendar floor"
            value={floor}
            onChange={(e) => level(e.target.value)}
          >
            <option value="">All floors</option>
            {data?.floors.map((f) => (
              <option value={f} key={f}>
                Floor {f}
              </option>
            ))}
          </select>
        </div>
        {error ? (
          <p role="alert">{error}</p>
        ) : !data ? (
          <p role="status">Loading calendar…</p>
        ) : (
          <>
            {(month || week) && (
              <div className="weekGrid">
                {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((x) => (
                  <small key={x}>{x}</small>
                ))}
                {Array.from({ length: count }, (_, i) => {
                  const date = add(start, i),
                    key = dateKey(date),
                    items = rows.filter(
                      (b) =>
                        b.start < stamp(add(date, 1)) && b.end > stamp(date),
                    );
                  return (
                    <button
                      key={key}
                      aria-label={key + " · " + items.length + " reservations"}
                      className={
                        month && date.getMonth() !== d.getMonth()
                          ? "outside"
                          : ""
                      }
                      aria-pressed={day === key}
                      onClick={() => choose(key)}
                    >
                      <b>{date.getDate()}</b>
                      {items.slice(0, week ? 5 : 2).map((b) => (
                        <span
                          key={b.id}
                          className={"visit " + b.status}
                          title={state(b) + " · " + label(b.vehicle)}
                        >
                          <span>
                            {b.slot} · {state(b)}
                          </span>
                        </span>
                      ))}
                      {items.length > (week ? 5 : 2) && (
                        <small>+{items.length - (week ? 5 : 2)}</small>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
            <h3>
              <CalendarDays />{" "}
              {d.toLocaleDateString([], {
                weekday: "long",
                day: "numeric",
                month: "long",
              })}
            </h3>
            {!agenda.length && <p>No reservations for this date.</p>}
            {agenda.map((b) => (
              <article className="row visitRow" key={b.id}>
                <div className="spacer">
                  <strong>
                    Floor {b.floor} · {b.slot}
                  </strong>{" "}
                  <span className={"visit " + b.status}>{state(b)}</span>
                  <p>
                    {when(b.start)} – {when(b.end)}
                  </p>
                  <small>
                    {label(b.vehicle)} · {b.vehicle?.colour}
                  </small>
                </div>
                {b.status === "active" && (
                  <>
                    {!admin && b.end > Date.now() / 1000 && (
                      <button onClick={() => open(b)}>
                        <QrCode />
                        Parking pass
                      </button>
                    )}
                    {!b.checked_in && (
                      <button
                        onClick={() => {
                          if (confirm("Cancel this reservation?"))
                            run(
                              "reservations/" +
                                encodeURIComponent(b.id) +
                                "/cancel",
                              {},
                              "PATCH",
                            );
                        }}
                      >
                        Cancel reservation
                      </button>
                    )}
                  </>
                )}
              </article>
            ))}
          </>
        )}
      </div>
      {modal && (
        <Modal
          title={modal === "book" ? "Plan your visit" : "Digital parking pass"}
          close={() => open(null)}
        >
          {modal === "book" ? (
            <Booking
              revision={revision}
              day={day}
              floors={data?.floors || []}
              filter={floor}
              done={(b) => {
                choose(dateKey(new Date(b.start * 1000)));
                open(b);
                refresh();
              }}
            />
          ) : current && current.status !== "active" ? (
            <p>Reservation {current.status}</p>
          ) : (
            <Pass
              key={String(!!current?.checked_in)}
              booking={current || modal}
            />
          )}
        </Modal>
      )}
    </div>
  );
}

export function Locate({ revision, go, session }) {
  const { data } = useRead("locate", revision);
  return data
    ?.filter((v) => !session || (v.kind === "charge" && v.id === session))
    .map((v) => (
      <button key={v.kind + v.id} onClick={() => go(v)}>
        <MapPin />
        Locate My Car ·{" "}
        {v.registration ? v.registration + " / " + v.slot : v.slot}
      </button>
    ));
}

export function Coordinates({ map, refresh }) {
  const [order, set] = useState(null),
    [reverse, turn] = useState(false),
    [error, fail] = useState("");
  if (!order)
    return (
      <button
        onClick={() => {
          set(map.bays.map((b) => b.id));
          turn(!!map.reverse);
        }}
      >
        Edit coordinates
      </button>
    );
  return (
    <section className="panel">
      <h3>Bay coordinates · Floor {map.floor}</h3>
      <div className="choices">
        {order.map((id, i) => (
          <label key={i}>
            Row {Math.floor(i / 6) + 1} · Column {(i % 6) + 1}
            <select
              value={id}
              onChange={(e) => {
                const a = [...order];
                a[order.indexOf(e.target.value)] = id;
                a[i] = e.target.value;
                set(a);
              }}
            >
              {order.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <div className="row">
        <button onClick={() => turn(!reverse)}>
          Entrance on {reverse ? "right" : "left"} · Reverse lane
        </button>
        <button onClick={() => set(null)}>Discard</button>
        <button
          className="primary"
          onClick={async () => {
            try {
              await api(
                "coordinates",
                { floor: map.floor, page: map.page, positions: order, reverse },
                "PUT",
              );
              set(null);
              refresh();
            } catch (e) {
              fail(e.message);
            }
          }}
        >
          Save layout
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
