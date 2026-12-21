const started=performance.now();

export function getHealth(_request, response) {
  response.set("Cache-Control","no-store").status(200).json({
    status: "ok",
    service: "smart-parking-ev-api",
    uptimeSeconds: Math.floor((performance.now()-started)/1000),
  });
}
