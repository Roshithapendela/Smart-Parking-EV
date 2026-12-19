import { fileURLToPath } from "node:url";
export function demoTarget(name, confirm) {
  delete process.env.DATABASE_URL;
  if (!/^demo-[a-z0-9-]{1,32}$/.test(name) || confirm !== name)
    throw Error("Confirm the dedicated demo target");
  process.env.PARKING_DATA_DIR = fileURLToPath(
    new URL("../.demo-data/" + name + "/", import.meta.url),
  );
  process.env.PARKVOLT_ISOLATED_DEMO = "yes";
}

// Remote mode never takes a connection from the normal application URL.
export function neonTarget(name, confirmation, rotated) {
  const raw = process.env.PARKVOLT_DEMO_DATABASE_URL;
  if (
    !raw ||
    !rotated ||
    raw === process.env.DATABASE_URL ||
    !/^demo-[a-z0-9-]{1,32}$/.test(name)
  )
    throw Error("Dedicated Neon target required");
  const u = new URL(raw);
  if (
    u.protocol !== "postgresql:" ||
    !/^ep-[a-z0-9-]+\.[a-z0-9.-]+\.neon\.tech$/.test(u.hostname) ||
    u.pathname !== "/" + name ||
    !u.password ||
    !u.username ||
    confirmation !== u.hostname + "/" + name ||
    [...u.searchParams.keys()].some(
      (k) => !["sslmode", "channel_binding"].includes(k),
    )
  )
    throw Error("Invalid Neon target");
  process.env.DATABASE_URL = raw;
  process.env.PARKVOLT_ISOLATED_DEMO = "yes";
  return name;
}
