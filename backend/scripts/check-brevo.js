import { sendBrevo, settings } from "../src/services/brevo.js";
const config = settings();
const headers = { "api-key": process.env.BREVO_API_KEY };
async function read(path) {
  const response = await fetch("https://api.brevo.com/v3/" + path, {
    headers,
    redirect: "error",
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw Error();
  return response.json();
}
try {
  if (
    !config ||
    process.argv[2] !== "--send-previews" ||
    !(await read("senders")).senders.some(
      (s) => s.active && s.email.toLowerCase() === config.sender,
    )
  )
    throw Error();
  const pending = new Map();
  for (const [kind, message] of Object.entries({
    reset: "",
    confirmed: "Sample reservation · Space A12",
    upcoming: "Sample arrival · Space A12",
    charged: "Sample session · Station E04",
    allocated: "Sample assignment · Station E04",
  })) {
    const result = await sendBrevo(config.sender, kind, {
      preview: true,
      message,
    });
    console.log(kind, result.status, result.code || "");
    if (result.status !== "accepted") throw Error();
    pending.set(kind, result.messageId);
  }
  for (let i = 0; i < 8 && pending.size; i++) {
    await new Promise((r) => setTimeout(r, 5000));
    const { events = [] } = await read(
      "smtp/statistics/events?limit=100&email=" +
        encodeURIComponent(config.sender),
    );
    for (const [kind, id] of pending) {
      const received = events.filter(
        (e) => e.messageId === id && e.email?.toLowerCase() === config.sender,
      );
      if (received.some((e) => e.event === "delivered")) {
        console.log(kind, "delivered");
        pending.delete(kind);
      } else if (
        received.some((e) => /bounce|blocked|invalid|error/i.test(e.event))
      ) {
        console.log(kind, "delivery failure");
        pending.delete(kind);
        process.exitCode = 1;
      }
    }
  }
  if (pending.size) {
    console.log("Awaiting confirmation:", ...pending.keys());
    process.exitCode = 1;
  }
} catch {
  console.error("Could not finish verified sender test");
  process.exitCode = 1;
}
