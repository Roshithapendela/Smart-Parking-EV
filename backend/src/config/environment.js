const DEFAULT_PORT = 3000;

function portFromEnvironment(value) {
  if (value === undefined) return DEFAULT_PORT;
  if (!/^[0-9]+$/.test(value)) throw new Error("PORT must be an integer between 1 and 65535");
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PORT must be an integer between 1 and 65535");
  return port;
}

export const environment = Object.freeze({
  nodeEnv: process.env.NODE_ENV ?? "development",
  port: portFromEnvironment(process.env.PORT),
});
