import express from "express";
import { fileURLToPath } from "node:url";
import { facility } from "./routes/facility.js";

import { healthRouter } from "./routes/healthRoutes.js";
import { errorHandler, notFound } from "./middleware/errors.js";

export const app = express();

app.disable("x-powered-by");
app.use(express.json({ limit: "1mb" }));
app.use("/api", healthRouter);
app.use("/api", facility);
app.use(express.static(fileURLToPath(new URL("../../frontend/dist/", import.meta.url))));
app.use(notFound);
app.use(errorHandler);
