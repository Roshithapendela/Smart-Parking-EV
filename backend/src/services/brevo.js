const copy = {
  verify:["Verify your ParkVolt email","Confirm your address","Use this single-use link to finish verification. Ignore this message if you did not register.","Verify email"],
  security:["ParkVolt security notice","Account security","If you do not recognize this activity, secure your account and review your sessions.","Review security"],
  payment:["ParkVolt test payment confirmed","Payment confirmed","Your test receipt is available in Billing. No real money was collected.","Open billing"],
  refund:["ParkVolt test refund confirmed","Refund confirmed","Stripe confirmed the test refund. No real funds moved.","Open billing"],
  reset: [
    "Reset your ParkVolt password",
    "Choose a new password",
    "This private link expires in 20 minutes and works once. If you didn't request it, ignore this email.",
    "Reset password",
  ],
  confirmed: [
    "Your parking reservation is confirmed",
    "Your space is booked",
    "Find your space in Parking layout and check in when you arrive.",
    "View reservation",
  ],
  upcoming: [
    "Your parking reservation starts soon",
    "Almost time to park",
    "Your arrival window opens within 15 minutes. Have your booking ready for check-in.",
    "View reservation",
  ],
  charged: [
    "Charging complete",
    "Ready for the road",
    "Your charging session has ended. Check your session history for details.",
    "View charging history",
  ],
  allocated: [
    "Your EV charger is assigned",
    "You're up next",
    "A compatible charger has been assigned to your waiting request.",
    "View charging session",
  ],
};
function escape(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("{", "&#123;")
    .replaceAll("}", "&#125;");
}
function address(value) {
  return (
    typeof value === "string" &&
    /^[a-z0-9_.+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(value) &&
    !/@(?:[^@]+\.)?(?:example\.(?:com|net|org)|test|invalid|localhost)$/i.test(
      value,
    )
  );
}
export function settings(env = process.env) {
  if (
    env.EMAIL_PROVIDER?.toLowerCase() !== "brevo" ||
    env.PARKVOLT_ISOLATED_DEMO === "yes" ||
    !env.BREVO_API_KEY ||
    !address(env.SMTP_FROM)
  )
    return;
  let origin;
  try {
    origin = new URL(env.APP_ORIGIN);
  } catch {
    return;
  }
  const local = ["localhost", "127.0.0.1"].includes(origin.hostname);
  if (
    origin.origin !== env.APP_ORIGIN ||
    !(
      origin.protocol === "https:" ||
      (local &&
        origin.protocol === "http:" &&
        env.NODE_ENV !== "production" &&
        !env.RENDER)
    )
  )
    return;
  const sender = env.SMTP_FROM.toLowerCase();
  const recipients = new Set([
    sender,
    ...(env.PARKVOLT_EMAIL_ALLOWLIST || "")
      .toLowerCase()
      .split(",")
      .map((v) => v.trim())
      .filter(address),
  ]);
  return { sender, origin: origin.origin, recipients };
}
export function render(
  kind,
  origin,
  { message = "", token, admin = false, preview = false } = {},
) {
  const [subject, title, body, action] = copy[kind];
  const reset = kind === "reset" || kind === "verify";
  if (reset && !preview && !/^[a-f0-9]{64}$/.test(token || ""))
    throw Error("Missing reset token");
  const link = origin + (reset ? (kind==="verify" ? "/#/verify/" : admin ? "/#/admin/reset/" : "/#/reset/") + token : kind==="security"?"/#/security": (["refund","payment"].includes(kind)?"/#/billing":"/#/customer"));
  const label = preview
    ? "TEST PREVIEW • No action required"
    : reset || kind==="security"
      ? "ACCOUNT SECURITY"
      : ["refund","payment"].includes(kind)?"TEST BILLING":kind === "confirmed" || kind === "upcoming"
        ? "PARKING"
        : "EV CHARGING";
  const textContent = [
    "ParkVolt",
    label,
    title,
    message,
    body,
    preview ? "Preview only. Links are disabled." : action + " — " + link,
  ]
    .filter(Boolean)
    .join("\n\n");
  const htmlContent = `<!doctype html><html lang="en"><body style="margin:0;background:#eff5f6;color:#112037;font-family:Arial,sans-serif">
 <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 12px">
 <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:22px;overflow:hidden">
 <tr><td style="background:#091b2c;color:white;padding:32px;font-size:26px;font-weight:bold">Park<span style="color:#48efb3">Volt</span>
 <div style="margin-top:30px;color:#76ebc5;letter-spacing:2px;font-size:11px">${label}</div>
 <h1 style="font-size:30px;line-height:1.2;margin:12px 0 0">${title}</h1></td></tr>
 <tr><td style="padding:30px;font-size:16px;line-height:1.6">
 ${message ? `<div style="background:#e9faf4;border-left:4px solid #10b981;padding:16px;color:#075c48;overflow-wrap:anywhere">${escape(message)}</div>` : ""}
 <p style="margin:20px 0">${body}</p>
 ${preview ? "<strong>Preview only. Links are disabled.</strong>" : `<a style="display:inline-block;background:#0bb884;color:#041b25;border-radius:12px;padding:14px 20px;text-decoration:none;font-weight:bold" href="${escape(link)}">${action} &#8594;</a>`}
 </td></tr><tr><td style="padding:20px 30px;border-top:1px solid #e4ebef;color:#536578;font-size:13px">ParkVolt &nbsp; / &nbsp; Smart parking &amp; EV charging</td></tr></table></td></tr></table></body></html>`;
  return {
    subject: (preview ? "[Test] " : "") + subject,
    textContent,
    htmlContent,
  };
}

export async function sendBrevo(
  email,
  kind,
  data,
  env = process.env,
  request = fetch,
) {
  const config = settings(env);
  if (!config || !config.recipients.has(email.toLowerCase()) || !address(email))
    return { status: "skipped" };
  const payload = {
    sender: { name: "ParkVolt", email: config.sender },
    to: [{ email }],
    ...render(kind, config.origin, data),
  };
  const response = await request("https://api.brevo.com/v3/smtp/email", {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(10000),
    headers: {
      "api-key": env.BREVO_API_KEY,
      "content-type": "application/json",
      accept: "application/json",
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok)
    return {
      status:
        response.status === 429 || response.status >= 500 ? "retry" : "failed",
      code: response.status,
    };
  const { messageId } = await response.json();
  return { status: messageId ? "accepted" : "failed", messageId };
}
