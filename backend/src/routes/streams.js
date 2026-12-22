import {revoked} from "../services/security.js";
import { Router } from "express";
import { authenticated, token } from "./auth.js";
import { accountTransaction } from "../services/engine.js";
import { sessionUser } from "../services/accounts.js";
import { updates } from "../services/lifecycle.js";

export const streams = Router();
const clients = new Set();
export function closeStreams() {
  for (const res of clients) res.end();
}

streams.get("/events", authenticated, (req, res) => {
  res.set({
    "Content-Type": "text/event-stream",
    "Cache-Control": "private, no-store, no-transform",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
  clients.add(res);
  res.write("retry: 3000\nevent: ready\ndata: sync\n\n");
  // No private data or identifiers on the wire. Always refetch through authorized routes.
  const send = () => {
    if (!res.write("event: change\ndata: sync\n\n")) res.end();
  };
  const check=async id=>{
    if(id!==req.user.id)return
    try{if(!await sessionUser(token(req)))res.end("event: expired\ndata: logout\n\n")}catch{res.end()}
  }
  revoked.on("check",check)
  let checking=false;
  const timer = setInterval(async () => {
    if (!res.write(": heartbeat\n\n")) return res.end();
    if (checking) return;
    checking = true;
    try {
      const user = await sessionUser(token(req));
      if (!user || user.id !== req.user.id || user.role !== req.user.role)
        res.end("event: expired\ndata: logout\n\n");
    } catch {
      res.end();
    } finally {
      checking = false;
    }
  }, 20000);
  updates.on("changed", send);
  res.once("close", () => {
    clients.delete(res);
    updates.off("changed", send);
    revoked.off("check",check);clearInterval(timer);
  });
});
streams.get("/notifications", authenticated, async (req, res) => {
  const before = req.query.before;
  if (
    before !== undefined &&
    (typeof before !== "string" || !/^\d{1,18}$/.test(before))
  )
    return res.status(400).json({ error: { message: "Invalid cursor" } });
  const result = await accountTransaction(
    async (db) =>
      (
        await db.query(
          `
 SELECT (SELECT count(*)::int FROM parkvolt.notifications WHERE customer=$1 AND read_at IS NULL) unread,
 ARRAY(SELECT to_jsonb(n)-'customer'-'email_status'-'email_due'-'email_attempts' FROM parkvolt.notifications n
 WHERE customer=$1 AND ($2::bigint IS NULL OR id<$2) ORDER BY id DESC LIMIT 50) items`,
          [req.user.id, before ?? null],
        )
      ).rows[0],
  );
  res.json(result);
});
streams.post("/notifications/:id/read", authenticated, async (req, res) => {
  if (!/^\d{1,18}$/.test(req.params.id))
    return res.status(400).json({ error: { message: "Invalid notification" } });
  const n = await accountTransaction(
    async (db) =>
      (
        await db.query(
          "UPDATE parkvolt.notifications SET read_at=coalesce(read_at,now()) WHERE customer=$1 AND id=$2 RETURNING id",
          [req.user.id, req.params.id],
        )
      ).rows.length,
  );
  if (!n)
    return res
      .status(404)
      .json({ error: { message: "Notification not found" } });
  res.json({ ok: true });
});
