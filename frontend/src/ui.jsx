import React, { useEffect, useRef, useState } from "react";
import {
  Sun,
  Moon,
  X,
  ArrowUpDown,
  Inbox,
} from "lucide-react";

export function Brand() {
  return (
    <a className="brand" href="#/">
      <img width="36" alt="" src="/volt.svg" />
      ParkVolt
    </a>
  );
}
export function Theme() {
  const [dark, setDark] = useState(
    document.documentElement.dataset.theme === "dark",
  );
  return (
    <button
      aria-label="Switch theme"
      onClick={() => {
        const theme = dark ? "light" : "dark";
        localStorage.setItem("parkvolt.theme", theme);
        document.documentElement.dataset.theme = theme;
        setDark(!dark);
      }}
    >
      {dark ? <Sun /> : <Moon />}
    </button>
  );
}
export { Welcome as Landing } from "./premium.jsx";
export function Modal({ title, close, drawer, children }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={drawer ? "drawer" : ""}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <header>
        <h2>{title}</h2>
        <button onClick={close} aria-label="Close">
          <X />
        </button>
      </header>
      {children}
    </dialog>
  );
}
export function Badge({ value }) {
  return <span className={"badge " + value.toLowerCase()}>{value}</span>;
}
export function Table({ title, rows, columns, actions, ordered = false }) {
  const [sort, setSort] = useState(null),
    [page, setPage] = useState(0);
  const last = Math.max(0, Math.ceil(rows.length / 10) - 1),
    current = Math.min(page, last);
  const sorted = sort
    ? [...rows].sort(
        (a, b) =>
          String(a[sort.key]).localeCompare(String(b[sort.key]), undefined, {
            numeric: true,
          }) * sort.direction,
      )
    : rows;
  return (
    <section className="panel">
      <h3>
        {title} <small>{rows.length}</small>
      </h3>
      {!rows.length ? (
        <div className="empty">
          <Inbox />
          No records yet.
        </div>
      ) : (
        <div className="scroll" role="region" aria-label={title || "Scrollable table"} tabIndex={0}>
          <table>
            <thead>
              <tr>
                {columns.map(([key, label]) => (
                  <th key={key}>
                    {ordered ? (
                      label
                    ) : (
                      <button
                        onClick={() => {
                          setPage(0);
                          setSort({
                            key,
                            direction: sort?.key === key ? -sort.direction : 1,
                          });
                        }}
                      >
                        {label}
                        <ArrowUpDown size={14} />
                      </button>
                    )}
                  </th>
                ))}
                {actions && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {sorted.slice(current * 10, current * 10 + 10).map((r) => (
                <tr key={r.id}>
                  {columns.map(([k, label, fmt]) => (
                    <td key={k} data-label={label}>{fmt ? fmt(r) : r[k]}</td>
                  ))}
                  {actions && (
                    <td className="actions">
                      <div className="row">{actions(r)}</div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {last > 0 && (
        <div className="row">
          <button disabled={!current} onClick={() => setPage(current - 1)}>
            Previous
          </button>
          {current + 1} / {last + 1}
          <button
            disabled={current === last}
            onClick={() => setPage(current + 1)}
          >
            Next
          </button>
        </div>
      )}
    </section>
  );
}
