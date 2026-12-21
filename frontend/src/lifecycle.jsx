import React, { useEffect, useState, useRef } from "react";
import { Bell, CalendarCheck, PlugZap, Check } from "lucide-react";
import { api } from "./auth.jsx";
import { Modal } from "./ui.jsx";
import "./styles/lifecycle.css";

function clock(seconds) {
  const n = Math.max(0, Math.floor(seconds));
  return (
    (n >= 86400 ? Math.floor(n / 86400) + "d " : "") +
    [Math.floor(n / 3600) % 24, Math.floor(n / 60) % 60, n % 60]
      .map((v) => String(v).padStart(2, "0"))
      .join(":")
  );
}
function useSeconds() {
  const [time, set] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => set(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(t);
  }, []);
  return time;
}
export function ReservationTime({ record: r }) {
  const now = useSeconds();
  if (r.status !== "active")
    return <span className={"badge " + r.status}>{r.status}</span>;
  const soon = now < r.start;
  const label = soon
    ? "Starts in"
    : now >= r.end
      ? "End reached"
      : r.checked_in
        ? "Checked in · ends in"
        : "Ends in";
  return (
    <span className="timeChip">
      {label} {now < r.end && clock((soon ? r.start : r.end) - now)}
    </span>
  );
}
export function SessionClock({ session: s }) {
  const now = useSeconds(),
    late = now >= s.end;
  const ratio = Math.max(
    0,
    Math.min(1, (now - s.start) / Math.max(1, s.end - s.start)),
  );
  return (
    <div className={"chargeClock" + (late ? " late" : "")}>
      <div
        className="durationDial"
        style={{ "--sweep": ratio * 360 + "deg" }}
        aria-hidden="true"
      >
        <PlugZap />
      </div>
      <div>
        <small>{late ? "Overdue by" : "Estimated time remaining"}</small>
        <strong>{clock(Math.abs(s.end - now))}</strong>
        <small>
          Elapsed {clock(now - s.start)}
          {s.simulated ? " · Simulation" : ""}
        </small>
      </div>
      {late && (
        <p>
          {s.simulated
            ? "Waiting for automatic completion."
            : "Charging may still be in progress. Confirm when the session ends."}
        </p>
      )}
    </div>
  );
}
export function LiveInbox({ refresh }) {
  const [box, setBox] = useState({ items: [], unread: 0 }),
    [open, show] = useState(false),
    [failed, error] = useState(false),
    [online, connect] = useState(false);
  const latest = useRef(refresh);
  latest.current = refresh;
  const request = useRef(0);
  async function load(before) {
    const seq = ++request.current;
    try {
      const next = await api(
        "notifications" + (before ? "?before=" + before : ""),
      );
      if (request.current !== seq) return;
      setBox((old) =>
        before ? { ...next, items: [...old.items, ...next.items] } : next,
      );
      error(false);
    } catch {
      error(true);
    }
  }
  useEffect(() => {
    let timer,
      retry,
      seen = false,
      closed = false,
      source;
    function sync() {
      // Navigation fetches fresh data. An older event should still refresh the inbox.
      const view = latest.current;
      clearTimeout(timer);
      timer = setTimeout(() => {
        load();
        if (latest.current === view) view();
      }, 180);
    }
    function start() {
      source = new EventSource("/api/events");
      source.addEventListener("ready", () => {
        connect(true);
        if (seen) sync();
        else load();
        seen = true;
      });
      source.addEventListener("change", sync);
      source.addEventListener("expired", () => {
        source.close();
        window.dispatchEvent(new CustomEvent("access-error", { detail: 401 }));
      });
      source.onerror = () => {
        connect(false);
        seen = true;
        if (source.readyState === EventSource.CLOSED && !closed) {
          api("auth/me").catch(() => {});
          retry = setTimeout(start, 5000);
        }
      };
    }
    start();
    return () => {
      closed = true;
      source.close();
      clearTimeout(retry);
      clearTimeout(timer);
      request.current++;
    };
  }, []);
  async function mark(n) {
    try {
      await api("notifications/" + n.id + "/read", {});
      setBox((old) => ({
        ...old,
        unread: Math.max(0, old.unread - 1),
        items: old.items.map((item) =>
          item.id === n.id ? { ...item, read_at: true } : item,
        ),
      }));
    } catch {
      error(true);
    }
  }
  return (
    <>
      <button
        className="inboxBell"
        aria-label={"Notifications, " + box.unread + " unread"}
        title={online ? "Notifications" : "Reconnecting to live updates"}
        onClick={() => {
          show(true);
          load();
        }}
      >
        <Bell />
        {box.unread > 0 && <b>{box.unread > 99 ? "99+" : box.unread}</b>}
      </button>
      {open && (
        <Modal title="Notifications" drawer close={() => show(false)}>
          <div className="inboxSummary">
            <strong>{box.unread} unread</strong>
            <small>{online ? "Live updates" : "Reconnecting…"}</small>
          </div>
          {failed && (
            <button onClick={() => load()}>Retry notifications</button>
          )}
          {!box.items.length && !failed && <p>No notifications yet.</p>}
          {box.items.map((n) => (
            <article
              className={"inboxItem" + (n.read_at ? "" : " fresh")}
              key={n.id}
            >
              {["allocated", "charged", "overdue"].includes(n.kind) ? (
                <PlugZap />
              ) : (
                <CalendarCheck />
              )}
              <div>
                <b>{n.message}</b>
                <small>{new Date(n.created_at).toLocaleString()}</small>
              </div>
              {!n.read_at && (
                <button
                  aria-label={"Mark " + n.record_id + " as read"}
                  onClick={() => mark(n)}
                >
                  <Check />
                </button>
              )}
            </article>
          ))}
          {box.items.length > 0 && box.items.length % 50 === 0 && (
            <button onClick={() => load(box.items.at(-1).id)}>
              Older notifications
            </button>
          )}
        </Modal>
      )}
    </>
  );
}
