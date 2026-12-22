import {activity,alertUser,revoked} from "./security.js";
import {failure} from "../observability.js";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { sendBrevo, settings } from "./brevo.js";
import nodemailer from "nodemailer";
import {
  digest,
  hash,
  prepareAccount,
  emailValue,
  limitAttempt,
} from "./accounts.js";
import { accountTransaction, ServiceError } from "./engine.js";

export async function invalidate(db, id) {
  await db.query("DELETE FROM parking_challenges WHERE user_id=$1 AND kind<>'verify'",[id]);
  await db.query("DELETE FROM parking_sessions WHERE user_id=$1", [id]);
  await db.query("DELETE FROM parking_resets WHERE user_id=$1", [id]);
}

export async function changePassword(user, body) {
  await limitAttempt("change:" + user.id, 10);
  const current = body?.currentPassword;
  if (
    typeof current !== "string" ||
    !current ||
    Buffer.byteLength(current) > 256
  )
    throw new ServiceError(400, "Enter your current password");
  const { encoded } = await prepareAccount({
    ...user,
    password: body.password,
  });
  await accountTransaction(async (db) => {
    const row = (
      await db.query(
        "SELECT password_hash FROM parking_users WHERE id=$1 AND status='ACTIVE' FOR UPDATE",
        [user.id],
      )
    ).rows[0];
    const [, salt, expected] = row?.password_hash.split("$") ?? [];
    if (
      !row ||
      !timingSafeEqual(await hash(current, salt), Buffer.from(expected, "hex"))
    )
      throw new ServiceError(400, "Incorrect current password");
    if (current === body.password)
      throw new ServiceError(400, "Choose a different password");
    await replace(db, user.id, encoded);
    await activity(db,user.id,"Password changed")
  });
  revoked.emit("check",user.id)
  await alertUser(user,"Password changed")
}
async function replace(db, id, encoded) {
  await db.query("UPDATE parking_users SET password_hash=$2 WHERE id=$1", [
    id,
    encoded,
  ]);
  await invalidate(db, id);
}

export function mailer() {
  if (process.env.EMAIL_PROVIDER?.toLowerCase()==="brevo") {
    if (!settings()) throw new ServiceError(503,"Password recovery is not configured");
    return async (email, token, role) => {
      const {status}=await sendBrevo(email,"reset",{token,admin:role==="ADMIN"});
      if(status!=="accepted" && status!=="skipped")throw Error("Delivery failed");
    };
  }
  const { SMTP_HOST, SMTP_USER, SMTP_PASSWORD, SMTP_FROM, APP_ORIGIN } =
    process.env;
  if (
    !SMTP_HOST ||
    !SMTP_USER ||
    !SMTP_PASSWORD ||
    !SMTP_FROM ||
    !APP_ORIGIN?.startsWith("https://") ||
    new URL(APP_ORIGIN).origin !== APP_ORIGIN
  )
    throw new ServiceError(503, "Password recovery is not configured");
  const transport = nodemailer.createTransport({
    host: SMTP_HOST,
    port: 465,
    secure: true,
    auth: { user: SMTP_USER, pass: SMTP_PASSWORD },
    connectionTimeout: 10000,
  });
  return (email, token, role) =>
    /@example\.(com|org|net)$/i.test(email) ? Promise.resolve() : transport.sendMail({
      from: SMTP_FROM,
      to: { address: email, name: "" },
      subject: "Reset your ParkVolt password",
      text:
        "Open this link within 20 minutes to reset your password. If you didn't request it, ignore this email.\n" +
        APP_ORIGIN +
        (role==="ADMIN" ? "/#/admin/reset/" : "/#/reset/") +
        token,
    });
}

export async function forgot(input, deliver, role="CUSTOMER") {
  const email = emailValue(input);
  await limitAttempt("recover:" + email, 4);
  const token = randomBytes(32).toString("hex");
  const created = await accountTransaction(async (db) => {
    const user = (
      await db.query(
        "SELECT id FROM parking_users WHERE email=$1 AND status='ACTIVE' AND role=$2 FOR UPDATE",
        [email,role],
      )
    ).rows[0];
    if (!user) return false;
    await db.query(
      `INSERT INTO parking_resets VALUES($1,$2,now()+interval '20 minutes')
      ON CONFLICT(user_id) DO UPDATE SET digest=excluded.digest,expires_at=excluded.expires_at`,
      [user.id, digest(token)],
    );
    return true;
  });
  if (created)
    void Promise.resolve()
      .then(() => deliver(email, token, role))
      .catch(() => {
        failure("email");
      });
}

export async function reset(body, role="CUSTOMER") {
  const invalid = () =>
    new ServiceError(400, "This link has expired or was already used");
  if (typeof body?.token !== "string" || !/^[a-f0-9]{64}$/.test(body.token))
    throw invalid();
  let target;
  const key = digest(body.token);
  await accountTransaction(async (db) => {
    const row = (
      await db.query(
        `SELECT u.id,u.name,u.email,u.role,u.verified_at FROM parking_users u
      JOIN parking_resets r ON r.user_id=u.id WHERE r.digest=$1 AND r.expires_at>now()
      AND u.status='ACTIVE' AND u.role=$2 FOR UPDATE OF u`,
        [key,role],
      )
    ).rows[0];
    if (!row) throw invalid();
    const { encoded } = await prepareAccount({
      ...row,
      password: body.password,
    });
    const removed = await db.query(
      "DELETE FROM parking_resets WHERE user_id=$1 AND digest=$2 AND expires_at>clock_timestamp() RETURNING user_id",
      [row.id, key],
    );
    if (!removed.rows.length) throw invalid();
    await replace(db, row.id, encoded);
    await activity(db,row.id,"Password reset")
    target=row
  });
  revoked.emit("check",target.id)
  await alertUser(target,"Password reset")
}
