import React, { useState, useEffect } from "react";
import { Plus, PlugZap, ShieldCheck, UserRound } from "lucide-react";
import { api, useAuth } from "./auth.jsx";
import { Modal } from "./ui.jsx";
import { Vehicle } from "./facility.jsx";
import "./styles/members.css";

export const connectors = [
  "CCS",
  "CCS1",
  "CCS2",
  "CHAdeMO",
  "Type1",
  "Type2",
  "NACS",
];
const options = (list) => list.map((x) => <option key={x}>{x}</option>);
function useAction() {
  const [busy, setBusy] = useState(false),
    [error, fail] = useState(""),
    [msg, say] = useState("");
  async function run(task) {
    setBusy(true);
    fail("");
    say("");
    try {
      say(await task());
    } catch (e) {
      fail(e.message);
    } finally {
      setBusy(false);
    }
  }
  return {
    busy,
    run,
    info: error ? (
      <p role="alert">{error}</p>
    ) : msg ? (
      <p className="success" role="status">
        {msg}
      </p>
    ) : busy ? (
      <p role="status">Working…</p>
    ) : null,
  };
}
function formAction(run, save) {
  return (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    run(() => save(data));
  };
}
function NewPassword() {
  return (
    <>
      <label>
        New password
        <input
          type="password"
          name="password"
          autoComplete="new-password"
          required
          minLength={15}
          maxLength={256}
        />
      </label>
      <small>
        Use at least 15 characters and at most 256 bytes. All sessions will end.
      </small>
    </>
  );
}
export function Recovery({ token, done }) {
  const { busy, run, info } = useAction();
  return (
    <>
      <form
        onSubmit={formAction(run, async (data) => {
          if (token) {
            await api("auth/reset", { ...data, token });
            done();
            return;
          }
          await api("auth/forgot", data);
          return "If your customer account is active, check your email for a link valid for 20 minutes.";
        })}
      >
        <h2>{token ? "Choose a new password" : "Recover your account"}</h2>
        {token ? (
          <NewPassword />
        ) : (
          <label>
            Email
            <input type="email" name="email" required maxLength={254} />
          </label>
        )}
        {info}
        <button className="primary" disabled={busy}>
          {token ? "Reset password" : "Send reset link"}
        </button>
      </form>
      <a href="#/login">Back to sign in</a>
    </>
  );
}
export function Profile({ profile }) {
  const { user, setUser } = useAuth(),
    edit = useAction(),
    change = useAction();
  return (
    <div className="memberGrid">
      <form
        className="panel member"
        onSubmit={formAction(edit.run, async (data) => {
          data.preferred_floor =
            data.preferred_floor === "" ? null : Number(data.preferred_floor);
          const saved = await api("account", data, "PUT");
          setUser({ ...user, name: saved.name });
          return "Profile updated";
        })}
      >
        <h2>
          <UserRound /> Personal information
        </h2>
        <small>{user.email}</small>
        <label>
          Name
          <input
            required
            maxLength={100}
            name="name"
            defaultValue={profile.name}
          />
        </label>
        <label>
          Phone number
          <input
            name="phone"
            type="tel"
            pattern="[+]?[0-9]{7,15}"
            placeholder="+12025550123"
            defaultValue={profile.phone}
          />
        </label>
        <h3>Parking preferences</h3>
        <label>
          Preferred floor
          <input
            type="number"
            min="0"
            max="2147483647"
            name="preferred_floor"
            placeholder="Any floor"
            defaultValue={profile.preferred_floor ?? ""}
          />
        </label>
        <label>
          Preferred connector
          <select
            name="preferred_connector"
            defaultValue={profile.preferred_connector}
          >
            <option value="">No preference</option>
            {options(connectors)}
          </select>
        </label>
        {edit.info}
        <button className="primary" disabled={edit.busy}>
          Save profile
        </button>
      </form>
      <form
        className="panel member"
        onSubmit={formAction(change.run, async (data) => {
          await api("account/password", data);
          setUser(null);
          location.hash = "/login";
        })}
      >
        <h2>
          <ShieldCheck /> Security
        </h2>
        <label>
          Current password
          <input
            required
            name="currentPassword"
            autoComplete="current-password"
            type="password"
          />
        </label>
        <NewPassword />
        {change.info}
        <button disabled={change.busy}>Change password</button>
      </form>
    </div>
  );
}
function CarEditor({ car, close, refresh }) {
  const [fuel, set] = useState(car.fuel || "Electric"),
    { busy, run, info } = useAction();
  return (
    <Modal title={car.id ? "Edit vehicle" : "Add vehicle"} close={close}>
      <form
        className="member"
        onSubmit={formAction(run, async (data) => {
          await api(
            car.id ? "vehicles/" + car.id : "vehicles",
            { connector: "", ...data },
            car.id ? "PUT" : "POST",
          );
          close();
          refresh();
        })}
      >
        <label>Body style<select name="body_style" defaultValue={car.body_style||"Sedan"}>{options(["Sedan","SUV","Hatchback","Coupe"])}</select></label>
        {["registration", "brand", "model", "colour"].map((k) => (
          <label key={k}>
            {k === "registration"
              ? "Registration number"
              : k[0].toUpperCase() + k.slice(1)}
            <input
              required
              name={k}
              defaultValue={car[k]}
              maxLength={k === "registration" ? 24 : 60}
            />
          </label>
        ))}
        <label>
          Fuel type
          <select
            name="fuel"
            value={fuel}
            onChange={(e) => set(e.target.value)}
          >
            {options([
              "Electric",
              "Plug-in hybrid",
              "Petrol",
              "Diesel",
              "Hybrid",
              "CNG",
            ])}
          </select>
        </label>
        {["Electric", "Plug-in hybrid"].includes(fuel) && (
          <label>
            EV connector
            <select name="connector" defaultValue={car.connector || "CCS"}>
              {options(connectors)}
            </select>
          </label>
        )}
        {info}
        <button disabled={busy} className="primary">
          Save vehicle
        </button>
      </form>
    </Modal>
  );
}
export function Garage({ cars, refresh }) {
  const [car, edit] = useState(null),
    { busy, run, info } = useAction();
  return (
    <>
      <div className="row">
        <p>
          {cars.length
            ? cars.length + " saved · Ready for your next visit"
            : "Save your first vehicle to speed up booking."}
        </p>
        <button className="primary" onClick={() => edit({})}>
          <Plus />
          Add vehicle
        </button>
      </div>
      {info}
      <div className="memberGrid">
        {cars.map((c) => (
          <article className="panel motor" key={c.id}>
            <div className="showroom">
              <Vehicle
                styleName={c.body_style} colour={c.colour}
                electric={!!c.connector}
                bay={c.registration}
              />
              <strong>{c.registration}</strong>
            </div>
            <div className="row">
            <small>{c.body_style}</small>
            <button aria-pressed={c.is_default} disabled={busy||c.is_default} onClick={()=>run(async()=>{
              await api("vehicles/"+c.id+"/default",{},"PUT");refresh();return "Default vehicle saved";
            })}>{c.is_default?"Default vehicle":"Make default"}</button></div>
            <h2>
              {c.brand} {c.model}
            </h2>
            <p>
              {c.colour} · {c.fuel}{" "}
              {c.connector && (
                <>
                  <PlugZap size={16} /> {c.connector}
                </>
              )}
            </p>
            <div className="row">
              <button onClick={() => edit(c)}>Edit</button>
              <button
                disabled={busy}
                onClick={() => {
                  if (
                    confirm(
                      "Remove " +
                        c.registration +
                        " from My Garage? Past records will be kept.",
                    )
                  )
                    run(async () => {
                      await api("vehicles/" + c.id, {}, "DELETE");
                      refresh();
                      return "Vehicle removed";
                    });
                }}
              >
                Remove
              </button>
            </div>
          </article>
        ))}
      </div>
      {car && (
        <CarEditor car={car} close={() => edit(null)} refresh={refresh} />
      )}
    </>
  );
}
export function Directory({ revision }) {
  const [query, set] = useState(""),
    [page, move] = useState(0),
    [rows, load] = useState(null),
    [version, bump] = useState(0),
    [error, fail] = useState("");
  const { busy, run, info } = useAction();
  useEffect(() => {
    let active = true;
    load(null);
    fail("");
    api("users?page=" + page + "&" + query)
      .then((r) => {
        if (active) load(r);
      })
      .catch((e) => {
        if (active) fail(e.message);
      });
    return () => {
      active = false;
    };
  }, [query, page, version, revision]);
  return (
    <section className="panel member">
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          move(0);
          set(new URLSearchParams(new FormData(e.currentTarget)).toString());
          bump((v) => v + 1);
        }}
      >
        <label>
          Name or email
          <input type="search" name="search" maxLength={254} />
        </label>
        <label>
          Account status
          <select name="status">
            <option value="">All statuses</option>
            {options(["ACTIVE", "DISABLED"])}
          </select>
        </label>
        <label>
          Role
          <select name="role">
            <option value="">All roles</option>
            {options(["ADMIN", "CUSTOMER"])}
          </select>
        </label>
        <button className="primary">Search accounts</button>
      </form>
      {info}
      {error ? (
        <p role="alert">{error}</p>
      ) : !rows ? (
        "Loading accounts…"
      ) : !rows.length ? (
        "No accounts found"
      ) : (
        rows.map((u) => {
          const active = u.status === "ACTIVE",
            action = active ? "Deactivate" : "Activate";
          return (
            <div className="row person" key={u.id}>
              <div>
                <b>{u.name}</b>
                <br />
                {u.email}
              </div>
              <small>
                {u.role} · {u.status}
              </small>
              {u.role === "CUSTOMER" && (
                <button
                  disabled={busy}
                  onClick={() => {
                    if (confirm(action + " " + u.email + "?"))
                      run(async () => {
                        await api(
                          "users/" + u.id,
                          { status: active ? "DISABLED" : "ACTIVE" },
                          "PATCH",
                        );
                        bump((v) => v + 1);
                        return "Account updated";
                      });
                  }}
                >
                  {action}
                </button>
              )}
            </div>
          );
        })
      )}
      <div className="row">
        <button disabled={!page} onClick={() => move(page - 1)}>
          Previous
        </button>
        Page {page + 1}
        <button disabled={rows?.length !== 25} onClick={() => move(page + 1)}>
          Next
        </button>
      </div>
    </section>
  );
}

export function VehicleChoice({ route, initial }) {
  const [state, set] = useState(null),
    choice = React.useRef();
  useEffect(() => {
    let active = true;
    Promise.all([api("vehicles"), api("account")])
      .then(([cars, profile]) => {
        if (active) {
          set({ cars, profile });
          const input = choice.current?.closest("form")?.elements.connector;
          const preferred=cars.find(c=>c.is_default&&c.connector);
          if(input&&!initial.connector)input.value=preferred?.connector||profile.preferred_connector||input.value;
        }
      })
      .catch(() => {
        if (active) set({ error: true });
      });
    return () => {
      active = false;
    };
  }, []);
  if (!state) return <small ref={choice}>Loading garage…</small>;
  if (state.error)
    return (
      <small>Garage unavailable. You can still enter details manually.</small>
    );
  const { cars, profile } = state,
    parking = route === "reservations";
  const eligible = cars.filter(
    (c) =>
      parking ||
      (c.connector &&
        (!initial.connector || initial.connector === c.connector)),
  );
  return (
    <>
      {parking && profile.preferred_floor != null && (
        <small>Preferred floor · {profile.preferred_floor}</small>
      )}
      <label>
        Saved vehicle
        <select
          name="vehicleId" defaultValue={eligible.find(c=>c.is_default)?.id||""}
          onChange={(e) => {
            const car = cars.find((c) => c.id === e.target.value);
            const connector = e.target.form.elements.connector;
            if (connector)
              connector.value =
                car?.connector ||
                initial.connector ||
                profile.preferred_connector ||
                "CCS";
          }}
        >
          <option value="">No saved vehicle</option>
          {eligible.map((c) => (
            <option key={c.id} value={c.id}>
              {c.registration} · {c.brand} {c.model}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}
