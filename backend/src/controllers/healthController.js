import { environment } from "../config/environment.js";

export function getHealth(_request, response) {
  response.status(200).json({
    status: "ok",
    service: "smart-parking-ev-api",
    environment: environment.nodeEnv,
  });
}
