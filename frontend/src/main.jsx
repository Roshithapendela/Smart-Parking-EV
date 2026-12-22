import { useCallback } from "react";
import { LiveInbox, ReservationTime } from "./lifecycle.jsx";
import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles/dashboard.css";

import { Access, api, useAuth, preview, DemoControls } from "./auth.jsx";

import "@fontsource-variable/inter";
import { Brand, Theme, Table, Modal, Badge } from "./ui.jsx";
import { Facility, BayDetails, Charging, Queue } from "./facility.jsx";
import { Overview, Layout, Technical, date, status } from "./insights.jsx";
import {
  House,
  SquareParking,
  Map,
  CalendarDays,
  PlugZap,
  ListOrdered,
  ChartColumn,
  Network,
  Menu,
  RefreshCw,
  UserRound,
  ChevronRight,
  Plus,
  LogOut,
} from "lucide-react";
document.documentElement.dataset.theme =
  localStorage.getItem("parkvolt.theme") || "light";
import {Calendar, Locate, Coordinates} from "./visits.jsx";
import {DriverDesk,AdminDesk} from "./premium.jsx";
const Billing=React.lazy(()=>import("./billing.jsx").then(m=>({default:m.Billing})));
import {Wallet} from "lucide-react";
const pages = [
  ["Overview", "Overview", "Home", House],
  ["Parking", "Parking management", "Find parking", SquareParking],
  ["Layout", "Parking layout", "Parking layout", Map],
  ["Reservations", "Reservations", "My reservations", CalendarDays],
  ["Calendar","Visit calendar","Visit calendar",CalendarDays],
  ["Charging", "EV charging", "EV charging", PlugZap],
  ["Queue", "Waiting queue", "My waiting requests", ListOrdered],
  ["Analytics", "Analytics", null, ChartColumn],
  ["Billing","Revenue","Billing",Wallet],
  ["Garage", null, "My Garage", CarFront],
  ["Account", null, "My profile", UserRound],
  ["Users", "User management", null, Users],
  ["Technical", "Engine performance", null, Network],
];
import { Garage, Profile, Directory, VehicleChoice, connectors } from "./members.jsx";
import { CarFront, Users } from "lucide-react";
const labels = {
  id: "ID",
  floor: "Floor",
  rate: "Hourly rate (paise)",
  ev: "EV capable",
  slot: "Slot ID",
  customer: "Customer ID",
  start: "Start time",
  end: "End time",
  connector: "Connector",
  power: "Power (kW)",
  energy: "Energy (kWh)",
};
function Form({
  title,
  fields,
  route,
  run,
  slots,
  customerForm,
  evOnly = false,
  initial = {},
  method,
  report,
}) {
  async function submit(e) {
    e.preventDefault();
    const form = e.currentTarget,
      data = new FormData(form),
      body = {};
    for (const key of fields) {
      const val = data.get(key);
      if (key === "ev") body.ev = val === "on";
      else if (["start", "end"].includes(key))
        body[key] = Math.floor(new Date(val).getTime() / 1000);
      else if (["floor", "rate", "power", "energy"].includes(key))
        body[key] = Number(val);
      else body[key] = val;
    }
    if(data.get("vehicleId")) body.vehicleId=data.get("vehicleId");
    if (route === "charging/allocate")
      body.start = Math.floor(Date.now() / 1000);
    if (
      ["id", "customer"].some(
        (k) =>
          body[k] &&
          (body[k].trim() !== body[k] || /[\x00-\x1f\x7f]/.test(body[k])),
      )
    )
      return report("Enter an ID without padding or control characters.");
    if (
      (body.start !== undefined && body.start < 0) ||
      (body.end !== undefined && body.end <= body.start)
    )
      return report("Enter an increasing time interval after 1970.");
    if (["power", "energy"].some((k) => body[k] !== undefined && body[k] <= 0))
      return report("Power and energy must be positive.");
    if (
      route === "reservations" &&
      !window.confirm(
        "Reserve " +
          body.slot +
          " from " +
          date(body.start) +
          " until " +
          date(body.end) +
          "?",
      )
    )
      return;
    if (
      route === "charging/allocate" &&
      !window.confirm(
        "Request " +
          body.connector +
          " at " +
          body.power +
          " kW for " +
          body.energy +
          " kWh now?",
      )
    )
      return;
    if (
      method === "PUT" &&
      !window.confirm("Save changes to " + initial.id + "?")
    )
      return;
    if (await run(route, body, method)) form.reset();
  }
  return (
    <form aria-label={title} onSubmit={submit}>
      <div className="fields">
        {customerForm && <VehicleChoice route={route} initial={initial}/>}
        {fields.map((key) => (
          <label key={key}>
            {labels[key]}
            {key === "connector" ? (
              <select
                aria-label={labels[key]}
                name={key}
                defaultValue={initial[key]}
              >
                {connectors.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            ) : key === "slot" ? (
              <select
                aria-label={labels[key]}
                name={key}
                required
                defaultValue={initial.slot ?? ""}
              >
                <option value="" disabled>
                  Select slot
                </option>
                {slots
                  .filter((s) => !evOnly || s.ev)
                  .map((s) => (
                    <option key={s.id}>{s.id}</option>
                  ))}
              </select>
            ) : (
              <input
                maxLength={160}
                max={["floor", "rate"].includes(key) ? 2147483647 : undefined}
                defaultChecked={key === "ev" ? initial.ev : undefined}
                defaultValue={key !== "ev" ? initial[key] : undefined}
                name={key}
                required={key !== "ev"}
                type={
                  key === "ev"
                    ? "checkbox"
                    : ["start", "end"].includes(key)
                      ? "datetime-local"
                      : ["power", "energy", "floor", "rate"].includes(key)
                        ? "number"
                        : "text"
                }
                min="0"
                step={["power", "energy"].includes(key) ? "any" : undefined}
              />
            )}
          </label>
        ))}
      </div>
      <button className="primary">{title}</button>
    </form>
  );
}
function Filters({ parking, apply, report, floors }) {
  const admin = useAuth().user.role === "ADMIN";
  function submit(event) {
    event.preventDefault();
    const params = new URLSearchParams();
    for (const [k, v] of new FormData(event.currentTarget))
      if (v) params.set(k, v);
    if (
      params.has("id") &&
      (params.get("id").trim() !== params.get("id") ||
        /[\x00-\x1f\x7f]/.test(params.get("id")))
    )
      return report("Invalid slot ID.");
    if (
      params.has("minRate") &&
      params.has("maxRate") &&
      Number(params.get("minRate")) > Number(params.get("maxRate"))
    )
      return report("Minimum rate exceeds maximum.");
    apply(params.toString());
  }
  return (
    <form onSubmit={submit} onReset={() => apply("")}>
      <div className="fields">
        {parking ? (
          <>
            <label>
              Search slot ID
              <input name="id" maxLength={160} />
            </label>
            {[
              ["floor", "Filter floor"],
              ["minRate", "Min rate (paise)"],
              ["maxRate", "Max rate (paise)"],
            ].map(([k, label]) => (
              <label key={k}>
                {label}
                {k === "floor" && floors?.length ? (
                  <select name="floor">
                    <option value="">All</option>
                    {floors.map((f) => (
                      <option key={f}>{f}</option>
                    ))}
                  </select>
                ) : (
                  <input type="number" min="0" max="2147483647" name={k} />
                )}
              </label>
            ))}
            {admin && (
              <label>
                Availability
                <select aria-label="Availability" name="status">
                  <option value="">All</option>
                  {["available", "unavailable", "occupied", "maintenance"].map(
                    (v) => (
                      <option key={v}>{v}</option>
                    ),
                  )}
                </select>
              </label>
            )}
          </>
        ) : (
          <>
            <label>
              Filter connector
              <select aria-label="Filter connector" name="connector">
                <option value="">All</option>
                {connectors.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            {admin && (
              <label>
                Availability
                <select aria-label="Availability" name="available">
                  <option value="">All</option>
                  <option value="true">Available</option>
                  <option value="false">Unavailable</option>
                </select>
              </label>
            )}
          </>
        )}
      </div>
      <button>Apply filters</button> <button type="reset">Clear filters</button>
    </form>
  );
}

const forms = {
  "Add slot": ["parking", ["id", "floor", "rate", "ev"]],
  "Add charger": ["chargers", ["id", "slot", "connector", "power"]],
  "Book slot": ["reservations", ["id", "customer", "slot", "start", "end"]],
  "Start charging": [
    "charging/allocate",
    ["id", "customer", "connector", "power", "energy"],
  ],
  "Join queue": ["queue", ["id", "customer", "connector", "power", "energy"]],
};
const active = (r) => r.status === "active";
const badge = (r) => <Badge value={r.status} />;
const duration = (r) => Math.ceil((r.end - r.start) / 60) + " min";
function Dashboard() {
  const { user, logout } = useAuth(),
    admin = user.role === "ADMIN";
  const [tab, setTab] = useState(!preview&&location.hash==="#/billing"?"Billing":"Overview"),
    [data, setData] = useState(null);
  const [syncError, setSyncError] = useState("");
  const [error, report] = useState(""),
    [notice, notify] = useState("");
  const [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true);
  const [revision, reload] = useState(0),
    [query, filter] = useState("");
  const [collapsed, toggle] = useState(false),
    [mobile, menu] = useState(false);
  const [modal, setModal] = useState(null),
    [grid, setGrid] = useState(false);
  const [interval, setIntervalValues] = useState({ start: "", end: "" });
  const [period, setPeriod] = useState("All"),
    [timeline, setTimeline] = useState(false);
  const [day, setDay] = useState("");
  const [located,mark]=useState(null);
  function locate(v){
    go("Layout");
    mark(v.slot);
    filter(new URLSearchParams({floor:v.floor,page:v.page}).toString());
  }
  const parking = ["Parking", "Layout"].includes(tab);
  const title = pages.find((row) => row[0] === tab)[admin ? 1 : 2];
  const refresh = useCallback(() => reload((v) => v + 1), [tab]);
  function go(page) {
    menu(false);
    if (tab === page) return;
    setData(null);
    setSyncError("");
    filter("");
    report("");
    notify("");
    mark(null);
    setTab(page);
    requestAnimationFrame(()=>document.getElementById("workspace")?.focus({preventScroll:true}));
    setGrid(false);
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    let current = true;
    const resources = {
      slots: "parking",
      bookings: "reservations",
      chargers: "chargers",
      sessions: "charging/sessions",
      waiting: "queue",
    };
    const paths = {
      Overview: {...resources,...(!admin&&!preview?{personal:"driver-summary"}:{})},
      Parking: { slots: "parking?" + query },
      Layout: { map: "experience/layout?" + query },
      Reservations: { bookings: "reservations", slots: "parking" },
      Charging: {
        live: "experience/charging",
        chargers: "chargers?" + query,
        sessions: "charging/sessions",
        waiting: "queue",
        ...(admin ? { slots: "parking" } : {}),
      },
      Queue: { queue: "experience/queue" },
      Billing:{},Calendar:{}, Garage: {cars:"vehicles"}, Account:{profile:"account"}, Users:{}, Technical: {},
    };
    let timer;
    async function load(background = false) {
      if (!background) setLoading(true);
      if (background && document.hidden) {
        timer = setTimeout(() => load(true), 20000);
        return;
      }
      try {
        const result =
          admin && ["Overview", "Analytics"].includes(tab)
            ? await api("state")
            : Object.fromEntries(
                await Promise.all(
                  Object.entries(paths[tab]).map(async ([key, path]) => [
                    key,
                    await api(path),
                  ]),
                ),
              );
        if (current) {
          setData(result);
          setSyncError("");
          if (!background) report("");
        }
      } catch (e) {
        if (current) {
          if (background)
            setSyncError("Refresh failed. Showing the last confirmed records.");
          else {
            setSyncError("");
            report(e.message);
            setData(null);
          }
        }
      } finally {
        if (current) {
          setLoading(false);
          if (["Layout", "Charging", "Queue"].includes(tab))
            timer = setTimeout(() => load(true), 90000);
        }
      }
    }
    load();
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [tab, revision, query, admin]);
  function show(value) {
    report("");
    notify("");
    setModal(value);
  }
  async function run(path, body, method) {
    setBusy(true);
    report("");
    notify("");
    try {
      await api(path, body, method);
      setModal(null);
      notify(
        path === "reservations"
          ? "Reservation " + body.id + " confirmed for " + body.slot + "."
          : "Changes saved.",
      );
      refresh();
      return true;
    } catch (e) {
      report(
        e.status === 409
          ? e.message +
              ". Check the identifier, availability and existing bookings or sessions."
          : e.message,
      );
      return false;
    } finally {
      setBusy(false);
    }
  }
  function action(label, path, body, method = "POST") {
    return (
      <button
        onClick={() => {
          if (window.confirm(label + " this record?")) run(path, body, method);
        }}
      >
        {label}
      </button>
    );
  }
  const pathFor = (r) =>
    (parking ? "parking" : tab === "Charging" ? "chargers" : "reservations") +
    "/" +
    encodeURIComponent(r.id);
  async function inspect(r, edit = false) {
    setBusy(true);
    try {
      show({ row: await api(pathFor(r)), edit });
    } catch (e) {
      report(e.message);
    } finally {
      setBusy(false);
    }
  }
  function controls(r) {
    const path = pathFor(r);
    if (tab === "Reservations")
      return (
        active(r) &&
        !r.checked_in && (
          <>
            {!preview &&
              r.start <= Date.now() / 1000 &&
              r.end > Date.now() / 1000 &&
              action("Check in", path + "/check-in", {})}
            {action("Cancel", path + "/cancel", {}, "PATCH")}
          </>
        )
      );
    if (!admin)
      return parking ? (
        <button
          className="primary"
          onClick={() =>
            show({ form: "Book slot", initial: { slot: r.id, ...interval } })
          }
        >
          Reserve
        </button>
      ) : (
        <button
          onClick={() =>
            show({
              form: "Start charging",
              initial: { connector: r.connector, power: r.power },
            })
          }
        >
          Request compatible charger
        </button>
      );
    return (
      <>
        {!preview && <button onClick={() => inspect(r, true)}>Edit</button>}
        {parking ? (
          <>
            {!r.maintenance &&
              action(
                r.available ? "Mark occupied" : "Mark available",
                path + "/availability",
                { available: !r.available },
                "PATCH",
              )}
            {action(
              r.maintenance ? "Return to service" : "Maintenance",
              path + "/maintenance",
              { enabled: !r.maintenance },
              "PATCH",
            )}
          </>
        ) : (
          !preview &&
          action(
            r.enabled ? "Disable" : "Enable",
            path + "/status",
            { enabled: !r.enabled },
            "PATCH",
          )
        )}
        {!preview && action("Remove", path, undefined, "DELETE")}
      </>
    );
  }
  const details = (r) => <button onClick={() => inspect(r)}>Details</button>;
  const add = (name) => (
    <button className="primary" onClick={() => show({ form: name })}>
      <Plus />
      {name}
    </button>
  );
  function editor() {
    const row = modal.row;
    const name = modal.form || (parking ? "Add slot" : "Add charger");
    const [route, keys] = forms[name];
    const fields = keys.filter(
      (k) => !(k === "id" && row) && !(k === "customer" && !admin),
    );
    return (
      <Form
        title={row ? "Save " + row.id : name}
        fields={fields}
        slots={data.map ? [{ id: modal.initial?.slot }] : data.slots || []}
        customerForm={!admin && !preview && ["reservations","charging/allocate","queue"].includes(route)}
        evOnly={route === "chargers"}
        initial={row || modal.initial || {}}
        method={row ? "PUT" : "POST"}
        route={row ? pathFor(row) : route}
        run={run}
        report={report}
      />
    );
  }
  function reservations() {
    const now = Date.now() / 1000;
    const rows = data.bookings
      .filter(
        (b) =>
          !day ||
          (b.start < new Date(day + "T24:00").getTime() / 1000 &&
            b.end > new Date(day + "T00:00").getTime() / 1000),
      )
      .filter(
        (r) =>
          period === "All" ||
          (period === "Upcoming"
            ? active(r) && r.start > now
            : period === "Past"
              ? r.end <= now
              : r.status === period),
      );
    return (
      <>
        <div className="row">
          <label>
            View
            <select value={period} onChange={(e) => setPeriod(e.target.value)}>
              {[
                "All",
                "Upcoming",
                "Past",
                "active",
                "completed",
                "expired",
                "cancelled",
              ].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <label>
            Reservation calendar
            <input
              type="date"
              value={day}
              onChange={(e) => setDay(e.target.value)}
            />
          </label>
          <button
            aria-pressed={timeline}
            onClick={() => setTimeline(!timeline)}
          >
            {timeline ? "Show table" : "Timeline"}
          </button>
        </div>
        {timeline ? (
          <section className="panel timeline">
            {!rows.length && "No records yet."}
            {[...rows]
              .sort((a, b) => a.start - b.start)
              .map((r) => (
                <button key={r.id} onClick={() => inspect(r)}>
                  {date(r.start)} → {date(r.end)} · Slot {r.slot} · {r.id}{" "}
                  <ReservationTime record={r} />
                </button>
              ))}
          </section>
        ) : (
          <Table
            title="Bookings"
            rows={rows}
            columns={[
              ["id", "Booking"],
              ...(!admin ? [["vehicle","Vehicle", r=>r.vehicle?.registration || "—"]] : []),
              ...customer,
              ["slot", "Slot"],
              ["start", "From", (r) => date(r.start)],
              ["end", "Until", (r) => date(r.end)],
              ["status", "Status", (r) => <ReservationTime record={r} />],
            ]}
            actions={(r) => (
              <>
                {details(r)}
                {controls(r)}
              </>
            )}
          />
        )}
      </>
    );
  }
  const customer = admin ? [["customer", "Customer"]] : [];
  const row =
    modal?.row && !modal.edit && tab === "Reservations"
      ? (data?.bookings?.find((b) => b.id === modal.row.id) ?? modal.row)
      : modal?.row;
  const bay = data?.map?.bays.find((s) => s.id === modal?.bay?.id);
  const alert = error && <p role="alert">{error}</p>;
  return (
    <div
      className={
        "app" + (collapsed ? " collapsed" : "") + (mobile ? " mobile" : "")
      }
    >
      <a className="skip" href="#workspace" onClick={e=>{e.preventDefault();document.getElementById("workspace").focus()}}>Skip navigation</a><aside>
        <Brand />
        <nav>
          {pages
            .filter(
              (p) => p[admin ? 1 : 2] && !(preview && ["Billing","Calendar","Garage","Account","Users","Technical"].includes(p[0])),
            )
            .map(([key, a, c, Icon]) => (
              <button
                title={admin ? a : c}
                aria-label={admin ? a : c}
                key={key}
                aria-current={key === tab ? "page" : undefined}
                onClick={() => go(key)}
              >
                <Icon />
                <span>{admin ? a : c}</span>
              </button>
            ))}
        </nav>
        {!preview && (
          <button onClick={logout} aria-label="Sign out">
            <LogOut />
            <span>Sign out</span>
          </button>
        )}
      </aside>
      {mobile && (
        <button
          className="shade"
          aria-label="Close navigation"
          onClick={() => menu(false)}
        />
      )}
      <div className="workspace">
        <header>
          <button
            aria-expanded={mobile||!collapsed&&window.innerWidth>850} aria-label="Toggle navigation"
            onClick={() =>
              matchMedia("(max-width: 850px)").matches
                ? menu(!mobile)
                : toggle(!collapsed)
            }
          >
            <Menu />
          </button>
          <span className="desktop">{admin ? "Admin" : "Customer"}</span>
          <ChevronRight />
          {title}
          <div className="spacer" />
          {!preview && <LiveInbox refresh={refresh} />}
          <Theme />
          <details>
            <summary aria-label="Profile">
              <UserRound />
            </summary>
            <section className="panel">
              <b>{user.name}</b>
              <p>{user.email}</p>
              <small>{user.role}</small>
              {!preview&&<a href="#/security">Security and sessions</a>}
              {!preview && <button onClick={logout}>Log out</button>}
            </section>
          </details>
        </header>
        <main id="workspace" tabIndex={-1}>
          {preview ? (
            <DemoControls />
          ) : (
            user.demo && (
              <div className="demoBar">
                Demo Mode · ParkVolt Tech Park · Synthetic facility
              </div>
            )
          )}
          <div className="row heading">
            <h1>
              {!admin && tab === "Overview" ? "Customer dashboard" : title}
            </h1>
            <button
              disabled={busy || loading}
              aria-label="Refresh"
              onClick={refresh}
            >
              <RefreshCw />
            </button>
            {!preview&&!admin&&["Layout","Overview"].includes(tab)&&<Locate revision={revision} go={locate}/>}
            {data && parking && admin && !preview && add("Add slot")}
            {data && tab === "Reservations" && add("Book slot")}
            {data && tab === "Charging" && (
              <>
                {admin && !preview && add("Add charger")}
                {add("Start charging")}
              </>
            )}
            {data && tab === "Queue" && add("Join queue")}
          </div>
          {notice && (
            <p className="success" role="status">
              {notice}
            </p>
          )}
          {syncError && <p role="alert">{syncError}</p>}
          {!modal && alert}
          {loading && (
            <div role="status" className="skeleton">
              Loading records…
            </div>
          )}
          {data && (
            <fieldset disabled={busy || loading}>
              {tab==="Overview"&&!admin&&!preview&&data.personal&&<DriverDesk data={data} user={user} go={go}/>}
              {tab==="Overview"&&admin&&!preview&&<AdminDesk data={data} go={go}/>}
              {["Overview", "Analytics"].includes(tab) && (
                <Overview
                  data={data}
                  admin={admin}
                  go={go}
                  demo={preview || user.demo}
                  analytics={tab === "Analytics"}
                />
              )}
              {tab==="Billing"&&<React.Suspense fallback={<p className="skeleton" role="status">Loading billing…</p>}><Billing admin={admin} revision={revision}/></React.Suspense>}
              {tab==="Calendar" && <Calendar admin={admin} revision={revision} refresh={refresh} run={run}/>}
              {tab==="Layout" && admin && !preview && data.map?.bays?.length>0 && <Coordinates key={query} map={data.map} refresh={refresh}/>}
              {tab==="Garage" && data.cars && <Garage cars={data.cars} refresh={refresh}/>}
              {tab==="Account" && data.profile && <Profile profile={data.profile}/>}
              {tab==="Users" && <Directory revision={revision}/>}
              {tab === "Technical" && <Technical />}
              {tab === "Charging" && (
                <Charging locate={admin||preview?null:locate} revision={revision} live={data.live} action={action} />
              )}
              {(tab === "Parking" || tab === "Charging") && (
                <Filters
                  key={tab}
                  parking={parking}
                  apply={(q) => {
                    filter(q);
                    refresh();
                  }}
                  report={report}
                />
              )}
              {!admin && tab === "Parking" && (
                <section className="panel">
                  <h3>Plan your visit</h3>
                  <div className="fields">
                    {["start", "end"].map((key) => (
                      <label key={key}>
                        {key === "start" ? "Arrival" : "Departure"}
                        <input
                          type="datetime-local"
                          value={interval[key]}
                          onChange={(e) =>
                            setIntervalValues({
                              ...interval,
                              [key]: e.target.value,
                            })
                          }
                        />
                      </label>
                    ))}
                  </div>
                  <p>
                    Spaces shown are available now. Your selected time is
                    checked when you confirm.
                  </p>
                </section>
              )}
              {tab === "Parking" && (
                <div className="row">
                  <button aria-pressed={!grid} onClick={() => setGrid(false)}>
                    Table
                  </button>
                  <button aria-pressed={grid} onClick={() => setGrid(true)}>
                    Grid
                  </button>
                </div>
              )}
              {tab === "Layout" && (
                <Facility
                  demo={preview || user.demo}
                  located={located}
                  map={data.map}
                  select={(bay) => show({ bay })}
                  selected={modal?.bay?.id}
                  navigate={(floor, page) =>
                    filter(new URLSearchParams({ floor, page }).toString())
                  }
                />
              )}
              {tab === "Parking" &&
                (grid ? (
                  <Layout key={query} slots={data.slots} open={inspect} />
                ) : (
                  <Table
                    title="Parking slots"
                    rows={data.slots}
                    columns={[
                      ["id", "Slot"],
                      ["floor", "Floor"],
                      ["rate", "Cents/hour"],
                      ["ev", "EV", (r) => (r.ev ? "Yes" : "No")],
                      [
                        "available",
                        "Status",
                        (r) => <Badge value={status(r)} />,
                      ],
                    ]}
                    actions={(r) => (
                      <>
                        {details(r)}
                        {!admin && controls(r)}
                      </>
                    )}
                  />
                ))}
              {tab === "Reservations" && reservations()}
              {tab === "Charging" && (
                <>
                  <Table
                    title="Chargers"
                    rows={data.chargers}
                    columns={[
                      ["id", "Charger"],
                      ["slot", "Slot"],
                      ["connector", "Connector"],
                      ["power", "kW"],
                      [
                        "available",
                        "Availability",
                        (r) => (
                          <Badge
                            value={r.available ? "Available" : "Unavailable"}
                          />
                        ),
                      ],
                    ]}
                    actions={details}
                  />
                  <Table
                    title="Sessions"
                    rows={data.sessions.map((r) => ({
                      ...r,
                      minutes: Math.ceil((r.end - r.start) / 60),
                    }))}
                    columns={[
                      ["id", "Session"],
              ...(!admin ? [["vehicle","Vehicle", r=>r.vehicle?.registration || "—"]] : []),
                      ...customer,
                      ["charger", "Charger"],
                      ["start", "Started", (r) => date(r.start)],
                      ["end", "Expected finish", (r) => date(r.end)],
                      ["minutes", "Est. duration", duration],
                      [
                        "status",
                        "Status",
                        (r) =>
                          active(r) ? (
                            <Badge value={r.overdue ? "Overdue" : "Charging"} />
                          ) : (
                            badge(r)
                          ),
                      ],
                    ]}
                    actions={
                      admin
                        ? (r) =>
                            active(r) && (
                              <>
                                {action("Finish", "charging/release", {
                                  id: r.id,
                                  outcome: "completed",
                                })}
                                {action("Cancel", "charging/release", {
                                  id: r.id,
                                  outcome: "cancelled",
                                })}
                              </>
                            )
                        : null
                    }
                  />
                  <button onClick={() => go("Queue")}>
                    View waiting requests ({data.waiting.length})
                  </button>
                </>
              )}
              {tab === "Queue" && (
                <>
                  <p>
                    Requests are checked in arrival order. If no compatible
                    charger is free, the request keeps its place.
                  </p>
                  {admin && (
                    <button
                      onClick={() =>
                        run("queue/dispatch", {
                          now: Math.floor(Date.now() / 1000),
                        })
                      }
                    >
                      Assign available chargers
                    </button>
                  )}
                  <Queue
                    queue={data.queue}
                    action={action}
                    admin={admin}
                    go={go}
                  />
                </>
              )}
            </fieldset>
          )}
        </main>
      </div>
      {modal && (
        <Modal
          key={modal.edit ? "edit" : "view"}
          title={
            modal.bay
              ? "Space " + modal.bay.id
              : row
                ? modal.edit
                  ? "Edit record"
                  : "Record details"
                : modal.form
          }
          close={() => {
            if (!busy) show(null);
          }}
          drawer={Boolean(modal.bay || (row && !modal.edit))}
        >
          {alert}
          <fieldset disabled={busy}>
            {modal.bay ? (
              bay ? (
                <BayDetails bay={bay}>
                  {(admin || bay.state === "Available") && controls(bay)}
                </BayDetails>
              ) : (
                <p>This space is no longer on this map.</p>
              )
            ) : row && !modal.edit ? (
              <>
                <dl>
                  {Object.entries(row).map(([key, value]) => (
                    <React.Fragment key={key}>
                      <dt>{labels[key] || key}</dt>
                      <dd>
                        {["start", "end"].includes(key)
                          ? date(value)
                          : key==="vehicle" ? [value.registration,value.brand,value.model].join(" · ") : String(value)}
                      </dd>
                    </React.Fragment>
                  ))}
                </dl>
                <div className="row">{controls(row)}</div>
              </>
            ) : (
              data && editor()
            )}
          </fieldset>
        </Modal>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")).render(
  <Access>
    <Dashboard />
  </Access>,
);

import "./styles/premium.css";
