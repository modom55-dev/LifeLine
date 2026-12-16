import "dotenv/config";
import express from "express";
import { createServer } from "http";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { ensureSessionSecret } from "./sessionSecret";
import { startWorker } from "../worker";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { adPhotoFor, prayerLineDeps, prayerRecordingFor, voicePrayerFor } from "../church";
import { registerPrayerLineRoutes } from "../prayerLine";
import { builtInDevotionalWeek, currentDevotional } from "../devotional";
import { serveStatic, setupVite } from "./vite";

async function startServer() {
  const secretSource = await ensureSessionSecret();
  console.log(`Session key loaded from ${secretSource}.`);
  const app = express();
  const server = createServer(app);
  app.disable("x-powered-by");
  // Behind a hosting proxy (HTTPS terminates there). Do not trust it for rate-limit IPs.
  app.set("trust proxy", 1);
  // Not embeddable in other sites; no public indexing.
  app.use((req, res, next) => {
    res.set("X-Frame-Options", "DENY");
    res.set("Strict-Transport-Security", "max-age=31536000");
    res.set("X-Robots-Tag", "noindex, nofollow, noarchive");
    res.set("Referrer-Policy", "no-referrer");
    res.set("X-Content-Type-Options", "nosniff");
    if (req.path.startsWith("/api/")) {
      res.set("Cache-Control", "private, no-store, max-age=0");
      res.set("Pragma", "no-cache");
    }
    next();
  });
  // Want Ads posts may carry up to 3 phone photos (shrunk in the browser first).
  app.use("/api/trpc/ads.submit", express.json({ limit: "3mb" }));
  // Recorded prayers, up to 8 MB of sound (about 15 minutes).
  app.use("/api/trpc/voice.save", express.json({ limit: "11mb" }));
  // Everything else is small; keep the tight limit.
  app.use(express.json({ limit: "256kb" }));
  app.use(express.urlencoded({ limit: "16kb", extended: false }));
  app.get("/api/health", (_req, res) => res.json({ status: "ok" }));
  app.get("/api/ads/photo/:id", async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) return res.status(404).end();
    try {
      const ctx = await createContext({ req, res } as any);
      const data = await adPhotoFor(ctx, id);
      if (!data) return res.status(404).end();
      res.set("Content-Type", "image/jpeg");
      res.set("Cache-Control", "private, max-age=3600");
      res.removeHeader("Pragma");
      res.send(data);
    } catch {
      res.status(404).end();
    }
  });
  // This week's devotional from the team sheet. Falls through to the copy built into the app
  // when the sheet has nothing newer.
  app.get("/devotional/devotional.json", async (_req, res, next) => {
    const fromSheet = await currentDevotional();
    const builtIn = builtInDevotionalWeek();
    if (!fromSheet || fromSheet.weekOf < builtIn) return next();
    res.set("Cache-Control", "no-store");
    // The PDF shipped with the app belongs to the built-in week only.
    res.json(fromSheet.weekOf === builtIn ? { ...fromSheet, pdf: "/devotional/weekly-devotional.pdf" } : fromSheet);
  });
  registerPrayerLineRoutes(app, prayerLineDeps);
  app.get("/api/prayer/recording/:id", async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) return res.status(404).end();
    try {
      const ctx = await createContext({ req, res } as any);
      await prayerRecordingFor(ctx, id, res);
    } catch {
      if (!res.headersSent) res.status(404).end();
    }
  });
  app.get("/api/voice-prayer/:id", async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) return res.status(404).end();
    try {
      const ctx = await createContext({ req, res } as any);
      await voicePrayerFor(ctx, id, res);
    } catch {
      if (!res.headersSent) res.status(404).end();
    }
  });
  registerOAuthRoutes(app);
  // tRPC API
  app.use(
    "/api/trpc",
    (req, res, next) => {
      // A custom header cannot be sent cross-origin without an approved preflight.
      // Do not add permissive CORS; every mutation is also guarded in its procedure.
      if (req.method === "POST" && req.headers["x-churchconnect"] !== "1") {
        res
          .status(403)
          .json({ error: "Required application request header is missing." });
        return;
      }
      next();
    },
    createExpressMiddleware({
      router: appRouter,
      createContext,
    })
  );
  // development mode uses Vite, production mode uses static files
  if (process.env.NODE_ENV === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const port = Number(process.env.PORT || "3000");
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error("Invalid PORT");
  server.on("error", error => {
    console.error("Server failed:", error.message);
    process.exit(1);
  });
  server.listen(port, "0.0.0.0", () => {
    console.log(`Server listening on port ${port}`);
    if (process.env.NODE_ENV !== "test") startWorker();
  });
}

startServer().catch(error => {
  console.error(error);
  process.exit(1);
});
