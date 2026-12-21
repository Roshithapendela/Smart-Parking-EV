import {failure} from "../observability.js";
export function notFound(_request, response) {
  response.status(404).json({ error: { code: "NOT_FOUND", message: "Route not found" } });
}

export function errorHandler(error, _request, response, next) {
  if (response.headersSent) return next(error);
  if (error.type === "entity.parse.failed") {
    return response.status(400).json({ error: { code: "INVALID_JSON", message: "Malformed JSON body" } });
  }
  if (error.type === "entity.too.large") {
    return response.status(413).json({ error: { code: "BODY_TOO_LARGE", message: "Request body is too large" } });
  }
  failure("request");
  return response.status(500).json({ error: { code: "INTERNAL_ERROR", message: "Internal server error" } });
}
