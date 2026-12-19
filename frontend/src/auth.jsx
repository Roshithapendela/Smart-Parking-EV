import React, { createContext, useContext, useEffect, useState } from "react";
import { Brand, Theme, Landing } from "./ui.jsx";
import { Eye, EyeOff } from "lucide-react";
export const preview =
  import.meta.env.DEV && import.meta.env.VITE_DEMO_MODE === "true";
const simulation = preview ? import("./mocks/mockApi.js") : null;
export function DemoControls() {
  const [module, ready] = useState(null);
  useEffect(() => {
    simulation?.then(ready);
  }, []);
  if (!module) return null;
  const { scenario, scenarios, people, user } = module.settings();
  return (
    <div className="row demoBar">
      <b>Demo Mode · ParkVolt Tech Park</b>
      <select
        aria-label="Scenario"
        value={scenario}
        onChange={(e) => module.change("scenario", e.target.value)}
      >
        {scenarios.map((s) => (
          <option key={s}>{s}</option>
        ))}
      </select>
      <select
        aria-label="Demo persona"
        value={user.id}
        onChange={(e) => module.change("persona", e.target.value)}
      >
        {people.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name} {p.vehicle?.id}
          </option>
        ))}
      </select>
      <small>Changing scenarios resets the simulation.</small>
    </div>
  );
}
const Auth = createContext(null);
export const useAuth = () => useContext(Auth);
export async function api(route, body, method = body ? "POST" : "GET") {
  if (preview)
    return structuredClone(
      await (await simulation).mockApi(route, body, method),
    );
  const response = await fetch("/api/" + route, {
    method,
    credentials: "same-origin",
    headers: { "Content-Type": "application/json", "X-Parking-Request": "1" },
    body: JSON.stringify(body),
  });
  const json = response.status === 204 ? {} : await response.json();
  if (!response.ok) {
    if (!route.startsWith("auth/") && [401, 403].includes(response.status))
      window.dispatchEvent(
        new CustomEvent("access-error", { detail: response.status }),
      );
    throw Object.assign(new Error(json.error?.message || "Request failed"), {
      status: response.status,
    });
  }
  return json;
}
const home = (user) => (user.role === "ADMIN" ? "/admin" : "/customer");
import { Recovery } from "./members.jsx";
export function Access({ children }) {
  const [user, setUser] = useState(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState("");
  const [visible, show] = useState(false);
  const [path, setPath] = useState(location.hash.slice(1) || "/");
  useEffect(() => {
    function navigate() {
      setPath(location.hash.slice(1) || "/");
      setError("");
    }
    function denied(event) {
      if (event.detail === 401) setUser(null);
      location.hash = event.detail === 401 ? "/unauthorized" : "/forbidden";
    }
    window.addEventListener("hashchange", navigate);
    window.addEventListener("access-error", denied);
    api("auth/me")
      .then((r) => setUser(r.user))
      .catch((e) => {
        if (e.status !== 401) setError(e.message);
      })
      .finally(() => setLoading(false));
    return () => {
      window.removeEventListener("hashchange", navigate);
      window.removeEventListener("access-error", denied);
    };
  }, []);
  useEffect(() => {
    if (path === "/how") document.getElementById("how")?.scrollIntoView();
    else window.scrollTo(0, 0);
    show(false);
  }, [path, loading]);
  async function submit(event) {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    setLoading(true);
    setError("");
    try {
      if (path === "/register") await api("auth/register", data);
      const { user: account } = await api("auth/login", {
        email: data.email,
        password: data.password,
      });
      setUser(account);
      location.hash = home(account);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }
  async function logout() {
    try {
      await api("auth/logout", {});
    } catch (e) {
      if (e.status !== 401) {
        setError(e.message);
        return;
      }
    }
    setUser(null);
    location.hash = "/login";
  }
  if (loading)
    return (
      <main>
        <p role="status">Loading account…</p>
      </main>
    );
  const message = error && <p role="alert">{error}</p>;
  if (
    path === "/forbidden" ||
    (user && ["/admin", "/customer"].includes(path) && path !== home(user))
  )
    return (
      <main>
        <h1>Access forbidden</h1>
        <a href={"#" + (user ? home(user) : "/login")}>Return to dashboard</a>
      </main>
    );
  if (
    !user &&
    (path === "/unauthorized" || ["/admin", "/customer"].includes(path))
  )
    return (
      <main>
        <h1>Sign-in required</h1>
        <p>Your session is missing or has expired.</p>
        <a href="#/login">Sign in</a>
      </main>
    );
  if (!user && ["/", "/how"].includes(path)) return <Landing />;
  if(path==="/forgot"||path.startsWith("/reset/"))return <main className="auth"><header><Brand/><Theme/></header>
  <Recovery key={path} token={path.split("/")[2]} done={()=>{
    setUser(null);history.replaceState(null,"","#/login");setPath("/login");setError("Password updated. Sign in again.");
  }}/></main>;
  if (!user) {
    const register = path === "/register";
    return (
      <main className="auth">
        <header>
          <Brand />
          <Theme />
        </header>
        {message}
        <form key={path} onSubmit={submit}>
          <h2>{register ? "Create customer account" : "Sign in"}</h2>
          <div className="fields">
            {register && (
              <label>
                Name
                <input
                  name="name"
                  autoComplete="name"
                  required
                  maxLength={100}
                />
              </label>
            )}
            <label>
              Email
              <input
                name="email"
                type="email"
                autoComplete="username"
                required
                maxLength={254}
              />
            </label>
            <label>
              Password
              <input
                name="password"
                type={visible ? "text" : "password"}
                autoComplete={register ? "new-password" : "current-password"}
                required
                minLength={register ? 15 : 1}
                maxLength={256}
              />
            </label>
            <button
              type="button"
              aria-label={visible ? "Hide password" : "Show password"}
              onClick={() => show(!visible)}
            >
              {visible ? <EyeOff /> : <Eye />}
            </button>
          </div>
          {register && <p>Use at least 15 characters.</p>}
          <button className="primary">
            {register ? "Register" : "Sign in"}
          </button>
        </form>
        {!register && !preview && <a href="#/forgot">Forgot password?</a>}
        <a href={register ? "#/login" : "#/register"}>
          {register ? "Sign in" : "Create account"}
        </a>
      </main>
    );
  }
  return (
    <Auth.Provider value={{ user, logout, setUser }}>
      {message}
      {children}
    </Auth.Provider>
  );
}
