import { createServer } from "node:http";
import { dedicatedFeed } from "./dedicated.ts";
import { driverFeed } from "./drivers.ts";
import { startHistory } from "./history.ts";
import { shared } from "./shared.ts";
import { FeedStatus, publicServerId } from "./status.ts";

const regions = shared(async () => {
  const response = await fetch(new URL("/town/list", process.env.MOTORTOWN_API_URL), {
    headers: {"X-API-Key": process.env.MOTORTOWN_API_KEY ?? ""},
    redirect: "error", signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) throw Error();
  const frame = await response.json();
  if (!frame.succeeded || !Array.isArray(frame.data?.towns)) throw Error();
  return frame.data.towns as unknown[];
}, (_, age) => age < 30000);

function observed<T>(load: () => Promise<T>, update: (frame?: T) => void) {
  return async () => {
    try {
      const frame = await load();
      update(frame);
      return frame;
    } catch (error) {
      update();
      throw error;
    }
  };
}

const status = new FeedStatus();
const market = observed(dedicatedFeed(), frame => status.market(frame));
const drivers = observed(driverFeed(), frame => status.drivers(frame));
let history: ReturnType<typeof startHistory>;
const allowedOrigins = new Set((process.env.MARKET_ALLOWED_ORIGINS ?? "").split(",").map(s => s.trim()).filter(Boolean));
const server = createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Market-Server-Id", publicServerId);
  if (allowedOrigins.size) res.setHeader("Vary", "Origin");
  if (req.headers.origin && allowedOrigins.has(req.headers.origin)) {
    res.setHeader("Access-Control-Allow-Origin", req.headers.origin);
    res.setHeader("Access-Control-Expose-Headers", "X-Market-Server-Id");
  }
  if (req.method !== "GET") {
    res.writeHead(405, {Allow: "GET"}).end();
    return;
  }
  let failureStatus = 503;
  let failureMessage = "Market unavailable";
  try {
    const url = new URL(req.url ?? "/", "http://localhost");
    let result: unknown;
    switch (url.pathname) {
      case "/api/market/dedicated":
        failureStatus = 502;
        failureMessage = "Game API unavailable";
        result = await market();
        break;
      case "/api/market/drivers":
        failureMessage = "Driver telemetry unavailable";
        result = await drivers();
        break;
      case "/api/market/regions":
        failureMessage = "Town statistics unavailable";
        result = await regions();
        res.setHeader("Cache-Control", "private, max-age=10");
        break;
      case "/api/market/history":
        failureMessage = "History unavailable";
        result = history.read(url.searchParams);
        if (!result) {
          res.writeHead(400).end("Invalid history query");
          return;
        }
        break;
      case "/api/market/status":
        result = status.read(history.latest());
        break;
      default:
        res.writeHead(404).end();
        return;
    }
    res.setHeader("Content-Type", "application/json");
    res.end(Buffer.isBuffer(result) ? result : JSON.stringify(result));
  } catch {
    res.writeHead(failureStatus).end(failureMessage);
  }
});
server.listen(Number(process.env.MARKET_PORT ?? 33342), process.env.MARKET_HOST || "127.0.0.1", () => {
  history = startHistory(market, drivers);
  const address = server.address();
  if (address && typeof address === "object") console.log("Market API listening on port", address.port);
});
function stop() {
  server.close();
  history?.close();
}
process.once("SIGTERM", stop);
process.once("SIGINT", stop);
