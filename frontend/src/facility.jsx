import {Rupees} from "./premium.jsx";
import { Locate } from "./visits.jsx";
import { SessionClock } from "./lifecycle.jsx";
import React, { useEffect, useState, useRef, useId } from "react";
import {
  ArrowRight,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  Zap,
  PlugZap,
  MoveHorizontal,
} from "lucide-react";
import { date } from "./insights.jsx";
import "./styles/facility.css";

const palette = new Map(Object.entries({
    silver:"#cbd5e1", white:"#fafafa", black:"#263140", blue:"#2974e6",
    red:"#db3341", grey:"#828da0", gray:"#828da0", green:"#138572", gold:"#dcad50"
  }));

export const Vehicle=React.memo(function Vehicle({ electric, styleName, colour, bay = "" }) {
  const hash = [...bay].reduce((v, c) => (v * 31 + c.charCodeAt(0)) >>> 0, 0);
  const kind = styleName || (electric ? "EV" : ["Sedan", "SUV", "Hatchback"][hash % 3]);
  const custom = colour && (palette.get(colour.toLowerCase())||(/^(#[a-f0-9]{6}|[a-z]+)$/i.test(colour)&&CSS.supports("color",colour)?colour:null));
  const paint = custom || [
    "#d8e4f1",
    "#de594c",
    "#839ab6",
    "#32af9a",
    "#da993e",
    "#ad9bdb",
  ][hash % 6];
  const uid = useId();
  return (
    <svg className={"vehicle " + kind} aria-hidden="true" viewBox="0 0 100 192">
      <defs>
        <linearGradient id={uid}>
          {["#63758c", "#fefefe", "#c6d2df", "#ffffff", "#96a6bd"].map(
            (c, i) => (
              <stop
                key={i}
                offset={i / 4}
                stopColor={
                  electric && !custom
                    ? ["#1547a6", "#82caff", "#3082ff", "#69bbff", "#194bba"][i]
                    : i === 0
                      ? c
                      : i === 3
                        ? "#f4f8ff"
                        : paint
                }
              />
            ),
          )}
        </linearGradient>
        <linearGradient id={uid + "g"} x2="1" y2="1">
          <stop stopColor="#071426" />
          <stop offset=".45" stopColor="#395267" />
          <stop offset=".48" stopColor="#24384b" />
          <stop offset="1" stopColor="#061120" />
        </linearGradient>
      </defs>
      <g fill={"url(#" + uid + ")"} stroke="#0b1a3080">
        {kind === "SUV" ? (
          <rect x="7" y="4" width="86" height="184" rx="19" />
        ) : (
          <path d="M10 156V48Q9 10 28 6Q50 1 72 6Q91 10 90 48V156Q90 182 76 186Q50 191 24 186Q10 182 10 156Z" />
        )}
        {kind === "SUV" && (
          <path d="M11 54V145M89 54V145" stroke="#172839" strokeWidth="4" />
        )}
        {kind === "Hatchback" && (
          <path d="M15 163H85" stroke="#354852" strokeWidth="5" />
        )}
        <path d="M14 62Q0 63 2 71L14 69M86 62Q100 63 98 71L86 69" />
        <path
          d="M21 21L28 44Q50 40 72 44L79 21M18 163Q50 175 82 163"
          fill="none"
          opacity=".42"
        />
        <g fill={"url(#" + uid + "g)"} stroke="#111e2a" strokeWidth="2">
          <path d="M17 55Q50 39 83 55L74 82Q50 78 26 82Z" />
          <path d="M25 130Q50 134 75 130L80 153Q50 163 20 153Z" />
          <path d="M15 65L22 85V126L15 146ZM85 65L78 85V126L85 146Z" />
        </g>
        <path d="M14 104H24M76 104H86" strokeWidth="3" />
        <path d="M12 48L11 148M88 48L89 148M23 15Q50 7 77 15M23 183Q50 188 77 183" fill="none" stroke="white" opacity=".65" strokeWidth="1.6"/>
        <path d="M16 101H84M28 46L20 24M72 46L80 24M19 162H81" fill="none" stroke="#081424" opacity=".35"/>
        <path d="M13 76V91M87 76V91M13 116V132M87 116V132" stroke="#0b1527" strokeLinecap="round" strokeWidth="2.3"/>
        <rect
          x="27"
          y="85"
          width="46"
          height="41"
          rx="9"
          fill={"url(#"+uid+"g)"}
          opacity={kind==="SUV"?.94:kind==="Coupe"?.86:.28}
        />
        <path
          d="M16 30Q17 9 35 13L30 19Z M84 30Q83 9 65 13L70 19Z"
          fill="white"
        />
        <path
          d="M15 166L36 174V181Q15 180 15 166M85 166L64 174V181Q85 180 85 166"
          fill="#ff414c"
        />
        <path d="M36 184H64" stroke="#26344a" strokeWidth="3" />
      </g>
    </svg>
  );
});
function Station() {
  return (
    <svg aria-hidden="true" className="station" viewBox="0 0 36 44">
      <path
        d="M22 9Q34 7 33 20V31Q29 37 23 29"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
      />
      <rect
        x="2"
        y="1"
        width="23"
        height="39"
        rx="5"
        fill="#eaf4ff"
        stroke="#577493"
      />
      <rect x="5" y="5" width="17" height="19" rx="3" fill="#12304f" />
      <path d="M16 6L8 16H13L11 22L19 12H14Z" fill="#48ffcb" />
      <path d="M0 41H28" stroke="#7994ae" strokeWidth="4" />
    </svg>
  );
}
function Space({ bay, selected, select }) {
  const { state, id } = bay;
  const car = state === "Charging" || state === "Occupied";
  const [leaving, leave] = useState(false);
  const previous = useRef(car);
  useEffect(() => {
    const departed = previous.current && !car;
    previous.current = car;
    leave(departed);
    if (departed) {
      const t = setTimeout(() => leave(false), 340);
      return () => clearTimeout(t);
    }
  }, [car]);
  return (
    <button
      className={"space " + state+(bay.located?" located":"")}
      aria-label={
        id + " · " + state + (bay.reserved && car ? " · Reserved" : "")
      }
      aria-pressed={selected}
      onClick={() => select(bay)}
    >
      <span className="paint">
        {car || leaving ? (
          <Vehicle styleName={bay.vehicle?.body_style} colour={bay.vehicle?.colour} electric={state === "Charging"} bay={id} />
        ) : state === "Maintenance" ? (
          <span className="barrier" />
        ) : state === "Reserved" ? (
          <CalendarClock />
        ) : (
          <strong>P</strong>
        )}
        {bay.stations.length > 0 && <Station />}
        {state === "Charging" && (
          <i>
            <Zap fill="currentColor" />
          </i>
        )}
        {bay.reserved && car && <CalendarClock className="bookMark" />}
        <small>{state}</small>
      </span>
      <b title={id}>{id}</b>
    </button>
  );
}
export function Facility({ located,map, select, selected, navigate, demo }) {
  const [zoom, scale] = useState(100);
  const viewport = useRef(null);
  const { floor, floors, bays, counts, page, pages } = map;
  useEffect(()=>{
    if(located)viewport.current?.querySelector(".located")?.scrollIntoView({block:"center",inline:"center"});
  },[located,floor,page]);
  if (!floors.length)
    return (
      <section className="panel">
        <h3>Schematic parking layout</h3>
        <p>No spaces yet.</p>
      </section>
    );
  const pan = (direction) =>
    viewport.current.scrollBy({
      left: direction * viewport.current.clientWidth * 0.7,
    });

  const right = map.reverse ?? (demo && import.meta.env.VITE_DEMO_ENTRANCE === "right");
  const columns = demo && import.meta.env.VITE_DEMO_COLUMNS === "4" ? 4 : 6;
  const lines = Array.from(
    { length: Math.ceil(bays.length / columns) },
    (_, i) => bays.slice(i * columns, (i + 1) * columns),
  );
  const row = (items) => (
    <div
      className="spaceRow"
      style={{ gridTemplateColumns: "repeat(" + columns + ",minmax(0,1fr))" }}
    >
      {items.map((b) => (
        <Space
          key={b.id}
          bay={{...b,located:b.id===located}}
          selected={selected === b.id}
          select={select}
        />
      ))}
    </div>
  );
  return (
    <section className="facility panel">
      <div className="row">
        <h3 className="spacer">Schematic parking layout</h3>
        <select
          aria-label="Parking floor"
          value={floor}
          onChange={(e) => navigate(e.target.value, 0)}
        >
          {floors.map((f) => (
            <option value={f} key={f}>
              Floor {f}
            </option>
          ))}
        </select>
        <div className="zoom">
          <button
            aria-label="Zoom out"
            disabled={zoom <= 75}
            onClick={() => scale(zoom - 25)}
          >
            <Minus />
          </button>
          <button aria-label="Reset zoom" onClick={() => scale(100)}>
            {zoom}%
          </button>
          <button
            aria-label="Zoom in"
            disabled={zoom >= 175}
            onClick={() => scale(zoom + 25)}
          >
            <Plus />
          </button>
        </div>
      </div>
      <div className="legend">
        <small>Floor totals</small>
        {Object.entries(counts).map(([name, n]) => (
          <span key={name} className={name}>
            <i />
            {name} <b>{n}</b>
          </span>
        ))}
      </div>
      <div
        className="asphalt"
        role="region"
        aria-label="Parking map, scroll to pan"
        tabIndex={0}
        ref={viewport}
        key={floor + "-" + page}
      >
        <div
          className="lot"
          style={{ width: zoom + "%", minWidth: 6.1 * zoom + "px" }}
        >
          {lines.map((items, i) => (
            <React.Fragment key={i}>
              {row(items)}
              {(i < lines.length - 1 || lines.length === 1) && (
                <div className={"road" + (right ? " reverse" : "")}>
                  <b>Entry</b>
                  <ArrowRight />
                  <span />
                  Driving lane {demo && page * 2 + i + 1}
                  <span />
                  <ArrowRight />
                  <b>Exit</b>
                </div>
              )}
            </React.Fragment>
          ))}
        </div>
      </div>
      <div className="row mapFoot">
        <button aria-label="Pan left" onClick={() => pan(-1)}>
          <ChevronLeft />
        </button>
        <MoveHorizontal />
        <button aria-label="Pan right" onClick={() => pan(1)}>
          <ChevronRight />
        </button>
        <small className="spacer">Select a bay for details</small>
        {pages > 1 && (
          <>
            <button disabled={!page} onClick={() => navigate(floor, page - 1)}>
              Previous
            </button>
            Section {page + 1} / {pages}
            <button
              disabled={page + 1 >= pages}
              onClick={() => navigate(floor, page + 1)}
            >
              Next
            </button>
          </>
        )}
      </div>
    </section>
  );
}
export function BayDetails({ bay: b, children }) {
  return (
    <>
      <div className="bayHero">
        <span className={b.state}>
          <i />
          {b.state}
        </span>
        <h2>{b.id}</h2>Floor {b.floor} · <Rupees paise={b.rate}/> / hour
        {b.vehicle&&<Vehicle styleName={b.vehicle.body_style} colour={b.vehicle.colour}/>}
      </div>
      <dl>
        <dt>EV compatible</dt>
        <dd>{b.ev ? "Yes" : "No"}</dd>
        <dt>Charger</dt>
        <dd>
          {b.stations.map((c) => (
            <p key={c.id}>
              {c.id} · {c.connector} · {c.power} kW ·{" "}
              {c.available && !b.reserved ? "Available" : "Unavailable"}
            </p>
          ))}
          {!b.stations.length && "None installed"}
        </dd>
      </dl>
      <h3>Reservations</h3>
      {b.reservations.map((r) => (
        <p key={r.id}>
          {r.id} · {date(r.start)} → {date(r.end)}
        </p>
      ))}
      {!b.reservations.length && (
        <p>
          {b.reserved
            ? "Reserved now"
            : "No upcoming reservations visible to you."}
        </p>
      )}
      <div className="row">{children}</div>
    </>
  );
}
export function Charging({ locate,revision,live, action }) {
  const [id, choose] = useState("");
  const s = live.sessions.find((r) => r.id === id) || live.sessions[0];
  if (!s)
    return (
      <section className="panel">
        <h3>Charging sessions</h3>
        <p>
          No active sessions. Start charging to see your allocation and
          estimated finish.
        </p>
      </section>
    );
  const nearby = live.ready.filter((c) => c.floor === s.floor);
  return (
    <section className="panel chargePanel">
      <div className="row">
        <h3 className="spacer">Active charging session</h3>
        <select
          aria-label="Session"
          value={s.id}
          onChange={(e) => choose(e.target.value)}
        >
          {live.sessions.map((r) => (
            <option key={r.id}>{r.id}</option>
          ))}
        </select>
      </div>
      <div className="chargeBody">
        <div className="evScene">
          <Station />
          <svg
            className="cable"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path d="M19 47 C19 87 40 87 40 63" />
          </svg>
          <Vehicle electric colour={s.vehicle?.colour} styleName={s.vehicle?.body_style}/>
          <i>
            <Zap fill="currentColor" />
          </i>
        </div>
        <div className="chargeInfo">
          <div className="identity">
            <small>{s.simulated?"SIMULATED SESSION":"CHARGING SESSION"} / FLOOR {s.floor}</small>
            {s.vehicle&&<><strong>{s.vehicle.brand} {s.vehicle.model}</strong>{s.vehicle.colour} / {s.vehicle.registration}</>}
          </div>
          <SessionClock session={s} />
          {s.estimate!=null&&<div className="energyBill"><span>Estimated cost</span><b><Rupees paise={s.estimate}/></b><small>Time tariff · <Rupees paise={s.tariff.rate}/> per hour</small></div>}
          <h3>
            {s.charger} · Space {s.slot}
          </h3>
          <p>
            {s.station.connector} · {s.station.power} kW rated power
          </p>
          <dl>
            <dt>Started</dt>
            <dd>{date(s.start)}</dd>
            <dt>Estimated finish</dt>
            <dd>{date(s.end)}</dd>
            {s.energy && (
              <>
                <dt>Requested energy</dt>
                <dd>{s.energy} kWh</dd>
              </>
            )}
            <dt>Estimated duration</dt>
            <dd>{Math.ceil((s.end - s.start) / 60)} min</dd>
          </dl>
          {locate&&<Locate session={s.id} revision={revision} go={locate}/>}
          {action("End session", "charging/end", { id: s.id })}
        </div>
      </div>
      <h4>Available chargers on floor {s.floor}</h4>
      <div className="row">
        {nearby.slice(0, 6).map((c) => (
          <span key={c.id}>
            <PlugZap /> {c.id} · {c.slot} · {c.connector} · {c.power} kW
          </span>
        ))}
        {!nearby.length && <p>None available on this floor.</p>}
      </div>
    </section>
  );
}
export function Queue({ queue, admin, action, go }) {
  const previous = useRef(queue.requests);
  const [confirmed, set] = useState([]);
  useEffect(() => {
    const pending = new Set(previous.current.map((r) => r.id));
    const allocated = queue.assigned.filter((s) => pending.has(s.id));
    if (allocated.length) set(allocated);
    previous.current = queue.requests;
  }, [queue]);
  return (
    <>
      {confirmed.map((s) => (
        <div className="success row" role="status" key={s.id}>
          Request {s.id} allocated to {s.charger} · Space {s.slot}
          <button onClick={() => go("Charging")}>View session</button>
        </div>
      ))}
      <section className="panel">
        <h3>
          {admin ? "Waiting in arrival order" : "My requests in arrival order"}
        </h3>
        {!queue.requests.length && <p>No pending requests.</p>}
        {queue.requests.map((r) => (
          <div className="row request" key={r.id}>
            <b aria-label={"Position " + r.position}>#{r.position}</b>
            <div className="spacer">
              <strong>
                {r.id} · {r.connector} · {r.power} kW
              </strong>
              <p>
                {admin && r.customer + " · "}
                {r.energy} kWh requested · {r.matching} matching chargers free
                now
              </p>
            </div>
            <span>Waiting</span>
            {action("Cancel", "queue/cancel", { id: r.id })}
          </div>
        ))}
        <small>
          Positions include all requests. Matching counts use connector and
          rated power. Dispatch checks the full charging interval.
        </small>
      </section>
      {queue.assigned.length > 0 && (
        <button onClick={() => go("Charging")}>
          View active allocations ({queue.assigned.length})
        </button>
      )}
    </>
  );
}
