import crypto from "node:crypto";
import type { Express, Request, Response } from "express";
import { and, desc, eq, gt, count } from "drizzle-orm";
import { outboundMessages, prayerMessages } from "../drizzle/schema";
import { ENV } from "./_core/env";
import { churchClock, churchTextNumber, messagingConfig } from "./messaging";
import { optOut, saveReply } from "./churchTexts";

/**
 * The church prayer line, (866) 655-PRAY.
 * Texts: saved, forwarded to the team (ALERT_PHONES / ALERT_EMAILS), and answered with a short thank-you.
 * Calls: a greeting, then up to 2 minutes of voicemail; the team gets a text and email with a link.
 * Twilio calls these routes; every request is checked against Twilio's signature.
 */
export const PRAYER_LINE_DISPLAY = "(866) 655-PRAY";
export const PRAYER_LINE_NUMBER = "+18666557729";

const AUTO_REPLY =
  "Thank you for reaching out to WholeLife Community Church. Your prayer request was received, and we are praying with you. In an emergency, call 911. Reply STOP to opt out.";
const TEAM_REPLY =
  "This is the WholeLife prayer line. To answer someone, text or call them from your own phone. Requests are also in LifeLine → Prayer Line.";
const WELCOME =
  "Thank you for calling the WholeLife Community Church prayer line. If this is an emergency, please hang up and dial 9 1 1.";
const MENU =
  "To leave a prayer request, press 1. To reach church administration, press 2.";
const GREETING =
  "We would be honored to pray with you. After the tone, please share your name and your prayer request. You have up to two minutes. When you are finished, you may hang up.";
/**
 * Who each menu option rings, and when (church time). Callers never see these numbers;
 * the phone shows (866) 655-PRAY. Env vars override the defaults.
 */
const LINES = {
  "2": {
    who: "church administration",
    phone: () => (process.env.PRAYER_LINE_ADMIN_PHONE ?? "").trim() || SHELLEY_DEFAULT,
    // Every day, 9 AM to 7 PM.
    open: (_day: number, hour: number) => hour >= 9 && hour < 19,
    closed: "Church administration is available daily from 9 A M to 7 P M.",
  },
} as const;
const SHELLEY_DEFAULT = "+12013625600";
const THANKS = "Thank you. Your prayer request was received, and we are praying with you. God bless you.";
// Carrier keywords: Twilio handles opt-out/help itself; never forward these.
const KEYWORDS = new Set(["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "REVOKE", "OPTOUT", "START", "UNSTOP", "YES", "HELP", "INFO"]);

const STOP_WORDS = new Set(["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT", "REVOKE", "OPTOUT"]);

const xml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const twiml = (res: Response, inner: string) =>
  res.type("text/xml").send(`<?xml version="1.0" encoding="UTF-8"?><Response>${inner}</Response>`);

export function prettyPhone(n: string) {
  const d = n.replace(/\D/g, "");
  const ten = d.length === 11 && d.startsWith("1") ? d.slice(1) : d;
  return ten.length === 10 ? `(${ten.slice(0, 3)}) ${ten.slice(3, 6)}-${ten.slice(6)}` : n;
}

/** Twilio's X-Twilio-Signature: base64 HMAC-SHA1 of the full URL plus sorted POST params. */
export function validTwilioSignature(url: string, params: Record<string, string>, signature: string, token: string) {
  const data = Object.keys(params)
    .sort()
    .reduce((acc, k) => acc + k + params[k], url);
  const expected = crypto.createHmac("sha1", token).update(data, "utf8").digest("base64");
  const a = Buffer.from(expected);
  const b = Buffer.from(signature || "");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function fromTwilio(req: Request) {
  const token = (process.env.TWILIO_AUTH_TOKEN ?? "").trim();
  if (!token || !ENV.appUrl) return false;
  const params: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.body ?? {})) params[k] = String(v);
  return validTwilioSignature(ENV.appUrl + req.originalUrl, params, String(req.headers["x-twilio-signature"] ?? ""), token);
}

const isTeam = (from: string) => messagingConfig.alertPhones.map(p => p.replace(/\D/g, "").slice(-10)).includes(from.replace(/\D/g, "").slice(-10));

async function queueTeam(db: any, subject: string, email: string, sms: string, now: Date) {
  const queue: (typeof outboundMessages.$inferInsert)[] = [];
  for (const to of messagingConfig.alertEmails)
    queue.push({ channel: "email", kind: "prayer_alert", recipient: to, subject, body: email, sendAfter: now, createdAt: now });
  for (const to of messagingConfig.alertPhones)
    queue.push({ channel: "sms", kind: "prayer_alert", recipient: to, body: sms, sendAfter: now, createdAt: now });
  if (queue.length) await db.insert(outboundMessages).values(queue);
}

export function registerPrayerLineRoutes(
  app: Express,
  deps: { database: () => Promise<any>; churchId: () => Promise<number> }
) {
  const link = () => (ENV.appUrl ? `${ENV.appUrl}/admin/prayer` : "LifeLine → Prayer Line");

  /** Texts and calls to the church's other number, which only sends news and reminders. */
  const toChurchNumber = async (req: Request) => {
    const to = String(req.body.To ?? "");
    return to !== PRAYER_LINE_NUMBER && to === (await churchTextNumber(await deps.database()));
  };

  app.post("/api/twilio/sms", async (req, res) => {
    if (!fromTwilio(req)) return res.status(403).end();
    const from = String(req.body.From ?? "").slice(0, 32);
    const body = String(req.body.Body ?? "").trim().slice(0, 1600);
    try {
      if (await toChurchNumber(req)) {
        const db = await deps.database();
        const word = body.toUpperCase();
        if (STOP_WORDS.has(word)) await optOut(db, await deps.churchId(), from);
        if (!from || KEYWORDS.has(word)) return twiml(res, "");
        const answer = await saveReply(db, await deps.churchId(), from, body);
        return twiml(res, answer ? `<Message>${xml(answer)}</Message>` : "");
      }
    } catch (error) {
      console.error("[church texts] reply failed", error);
      return twiml(res, "");
    }
    if (!from || KEYWORDS.has(body.toUpperCase())) return twiml(res, "");
    if (isTeam(from)) return twiml(res, `<Message>${xml(TEAM_REPLY)}</Message>`);
    try {
      const db = await deps.database();
      const churchId = await deps.churchId();
      const now = new Date();
      const hourAgo = new Date(now.getTime() - 60 * 60 * 1000);
      const [{ n: recent }] = await db
        .select({ n: count() })
        .from(prayerMessages)
        .where(and(eq(prayerMessages.fromNumber, from), eq(prayerMessages.kind, "text"), gt(prayerMessages.createdAt, hourAgo)));
      await db.insert(prayerMessages).values({ churchId, kind: "text", fromNumber: from, body: body || "(no text)", createdAt: now });
      // Forward at most 5 texts per number per hour; everything is still saved.
      if (Number(recent) < 5) {
        const who = prettyPhone(from);
        await queueTeam(
          db,
          `Prayer request from ${who}`,
          `A prayer request came in by text to ${PRAYER_LINE_DISPLAY}.\n\nFrom: ${who}\n\n${body}\n\nSee all requests: ${link()}`,
          `Prayer line text from ${who}: ${body.slice(0, 600)}`,
          now
        );
      }
      // Thank them once per day, not on every message.
      const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      const [{ n: today }] = await db
        .select({ n: count() })
        .from(prayerMessages)
        .where(and(eq(prayerMessages.fromNumber, from), eq(prayerMessages.kind, "text"), gt(prayerMessages.createdAt, dayAgo)));
      return twiml(res, Number(today) <= 1 ? `<Message>${xml(AUTO_REPLY)}</Message>` : "");
    } catch (error) {
      console.error("[prayer line] text failed", error);
      return twiml(res, `<Message>${xml(AUTO_REPLY)}</Message>`);
    }
  });

  const say = (t: string) => `<Say voice="Polly.Joanna">${xml(t)}</Say>`;
  const record = () =>
    say(GREETING) +
    `<Record maxLength="120" playBeep="true" trim="trim-silence" action="/api/twilio/voice-done" recordingStatusCallback="/api/twilio/recording" recordingStatusCallbackMethod="POST"/>` +
    say("We did not receive a message. God bless you. Goodbye.");

  const recordOnly = () =>
    `<Record maxLength="120" playBeep="true" trim="trim-silence" action="/api/twilio/voice-done" recordingStatusCallback="/api/twilio/recording" recordingStatusCallbackMethod="POST"/>` +
    say("We did not receive a message. God bless you. Goodbye.");
  // Labels the call's record so voicemails show who they were meant for.
  const noteFor = async (req: Request, note: string) => {
    try {
      const db = await deps.database();
      await db
        .update(prayerMessages)
        .set({ body: note })
        .where(eq(prayerMessages.callSid, String(req.body.CallSid ?? "")));
    } catch {
      /* labeling is optional */
    }
  };

  app.post("/api/twilio/voice", async (req, res) => {
    if (!fromTwilio(req)) return res.status(403).end();
    try {
      if (await toChurchNumber(req))
        return twiml(res, say("Thank you for calling WholeLife Community Church. This number only sends text messages. For prayer, or to reach the church office, please call 8 6 6. 6 5 5. 7 7 2 9. God bless you.") + "<Hangup/>");
      const db = await deps.database();
      await db.insert(prayerMessages).values({
        churchId: await deps.churchId(),
        kind: "voicemail",
        fromNumber: String(req.body.From ?? "unknown").slice(0, 32),
        callSid: String(req.body.CallSid ?? "").slice(0, 64),
        createdAt: new Date(),
      });
    } catch (error) {
      console.error("[prayer line] call log failed", error);
    }
    // Menu: 1 (or no choice) = prayer voicemail, 2 = church administration.
    twiml(
      res,
      say(WELCOME) +
        `<Gather numDigits="1" timeout="6" action="/api/twilio/menu" method="POST">${say(MENU)}</Gather>` +
        `<Gather numDigits="1" timeout="6" action="/api/twilio/menu" method="POST">${say(MENU)}</Gather>` +
        record()
    );
  });

  app.post("/api/twilio/menu", async (req, res) => {
    if (!fromTwilio(req)) return res.status(403).end();
    const digit = String(req.body.Digits ?? "");
    const line = digit === "2" ? LINES["2"] : null;
    if (!line) return twiml(res, record());
    const phone = line.phone();
    const { weekday, hour } = churchClock();
    if (!phone || !line.open(weekday, hour)) {
      await noteFor(req, `For ${line.who} (after hours)`);
      return twiml(res, say(line.closed) + say("Please leave your name, number, and message after the tone.") + recordOnly());
    }
    await noteFor(req, `For ${line.who}`);
    twiml(
      res,
      say(`Please hold while we connect you to ${line.who}.`) +
        `<Dial timeout="18" callerId="${PRAYER_LINE_NUMBER}" action="/api/twilio/dial-done" method="POST"><Number>${xml(phone)}</Number></Dial>`
    );
  });

  // After the administration phone rang: if nobody answered, take a voicemail.
  app.post("/api/twilio/dial-done", (req, res) => {
    if (!fromTwilio(req)) return res.status(403).end();
    const status = String(req.body.DialCallStatus ?? "");
    if (status === "completed") return twiml(res, "<Hangup/>");
    twiml(res, say("No one is available right now. Please leave your name, number, and message after the tone.") + recordOnly());
  });

  app.post("/api/twilio/voice-done", (req, res) => {
    if (!fromTwilio(req)) return res.status(403).end();
    twiml(res, `<Say voice="Polly.Joanna">${xml(THANKS)}</Say><Hangup/>`);
  });

  app.post("/api/twilio/recording", async (req, res) => {
    if (!fromTwilio(req)) return res.status(403).end();
    res.status(204).end();
    try {
      if (String(req.body.RecordingStatus ?? "completed") !== "completed") return;
      const db = await deps.database();
      const callSid = String(req.body.CallSid ?? "");
      const url = String(req.body.RecordingUrl ?? "");
      const seconds = Number(req.body.RecordingDuration ?? 0) || 0;
      if (!callSid || !url.startsWith("https://api.twilio.com/")) return;
      const [row] = await db.select().from(prayerMessages).where(eq(prayerMessages.callSid, callSid)).limit(1);
      if (!row || row.recordingUrl) return;
      await db.update(prayerMessages).set({ recordingUrl: url, recordingSeconds: seconds }).where(eq(prayerMessages.id, row.id));
      const who = prettyPhone(row.fromNumber);
      const label = row.body ? ` ${row.body.toLowerCase()}` : " (prayer request)";
      await queueTeam(
        db,
        `Voicemail from ${who}${label}`,
        `A voicemail (${seconds} seconds) came in on ${PRAYER_LINE_DISPLAY}${label}.\n\nFrom: ${who}\n\nListen in LifeLine: ${link()}`,
        `655-PRAY voicemail from ${who}${label} (${seconds} sec). Listen: ${link()}`,
        new Date()
      );
    } catch (error) {
      console.error("[prayer line] recording failed", error);
    }
  });
}

/** Newest first; voicemails show only once a recording arrived (hang-ups are left out). */
export async function listPrayerMessages(db: any, churchId: number) {
  const rows = await db
    .select()
    .from(prayerMessages)
    .where(eq(prayerMessages.churchId, churchId))
    .orderBy(desc(prayerMessages.createdAt))
    .limit(200);
  return rows
    .filter((r: any) => r.kind === "text" || r.recordingUrl)
    .map((r: any) => ({
      id: r.id,
      kind: r.kind,
      from: prettyPhone(r.fromNumber),
      fromRaw: r.fromNumber,
      body: r.body,
      seconds: r.recordingSeconds,
      hasRecording: Boolean(r.recordingUrl),
      status: r.status,
      createdAt: r.createdAt,
    }));
}

/** Streams a voicemail from Twilio for a signed-in leader. */
export async function streamRecording(db: any, churchId: number, id: number, res: Response) {
  const [row] = await db
    .select()
    .from(prayerMessages)
    .where(and(eq(prayerMessages.id, id), eq(prayerMessages.churchId, churchId)))
    .limit(1);
  if (!row?.recordingUrl) return res.status(404).end();
  const sid = (process.env.TWILIO_ACCOUNT_SID ?? "").trim();
  const token = (process.env.TWILIO_AUTH_TOKEN ?? "").trim();
  const upstream = await fetch(`${row.recordingUrl}.mp3`, {
    headers: { Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}` },
    signal: AbortSignal.timeout(20000),
  });
  if (!upstream.ok) return res.status(502).end();
  res.set("Content-Type", "audio/mpeg");
  res.set("Cache-Control", "private, max-age=600");
  res.removeHeader("Pragma");
  res.send(Buffer.from(await upstream.arrayBuffer()));
}
