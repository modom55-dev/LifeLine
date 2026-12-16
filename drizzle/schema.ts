import {
  boolean,
  datetime,
  int,
  json,
  mysqlEnum,
  mysqlTable,
  text,
  timestamp,
  varchar,
  index,
  customType,
  primaryKey,
  uniqueIndex,
} from "drizzle-orm/mysql-core";
import type { Bulletin } from "../shared/bulletin";

export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});
export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

// No role fallback: the authenticated Google openId must match this exact owner.
export const churches = mysqlTable("churches", {
  id: int("id").autoincrement().primaryKey(),
  slug: varchar("slug", { length: 80 }).notNull().unique(),
  name: varchar("name", { length: 180 }).notNull(),
  location: varchar("location", { length: 180 }).notNull(),
  serviceTime: varchar("serviceTime", { length: 40 }).notNull(),
  ownerOpenId: varchar("ownerOpenId", { length: 64 }),
  activationKeyHash: varchar("activationKeyHash", { length: 64 }),
  activationExpiresAt: datetime("activationExpiresAt", {
    mode: "date",
    fsp: 3,
  }),
  ownerClaimedAt: datetime("ownerClaimedAt", { mode: "date", fsp: 3 }),
  seedVersion: int("seedVersion").default(1).notNull(),
  /** Set when the owner opens LifeLine to the whole congregation. Null = private pilot. */
  launchedAt: datetime("launchedAt", { mode: "date", fsp: 3 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const churchBulletins = mysqlTable("churchBulletins", {
  id: int("id").autoincrement().primaryKey(),
  churchId: int("churchId")
    .notNull()
    .unique()
    .references(() => churches.id, { onDelete: "cascade" }),
  draft: json("draft").$type<Bulletin>().notNull(),
  published: json("published").$type<Bulletin>(),
  revision: int("revision").default(1).notNull(),
  savedAt: datetime("savedAt", { mode: "date", fsp: 3 }).notNull(),
  publishedAt: datetime("publishedAt", { mode: "date", fsp: 3 }),
});

export const pilotInvites = mysqlTable(
  "pilotInvites",
  {
    id: int("id").autoincrement().primaryKey(),
    churchId: int("churchId")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    label: varchar("label", { length: 120 }).notNull(),
    tokenHash: varchar("tokenHash", { length: 64 }).notNull().unique(),
    expiresAt: datetime("expiresAt", { mode: "date", fsp: 3 }).notNull(),
    revokedAt: datetime("revokedAt", { mode: "date", fsp: 3 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 }).notNull(),
  },
  table => [index("pilotInvites_churchId_idx").on(table.churchId)]
);

// Server-generated settings (e.g. the session-signing key when SESSION_SECRET is
// not supplied). Never exposed through any API.
export const appSettings = mysqlTable("appSettings", {
  name: varchar("name", { length: 64 }).primaryKey(),
  value: varchar("value", { length: 256 }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

/** Connection Cards submitted from the member bulletin. Private to the owner. */
export const connectionCards = mysqlTable(
  "connectionCards",
  {
    id: int("id").autoincrement().primaryKey(),
    churchId: int("churchId")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 120 }).notNull(),
    email: varchar("email", { length: 254 }),
    phone: varchar("phone", { length: 40 }),
    firstTime: boolean("firstTime").default(false).notNull(),
    interests: json("interests").$type<string[]>().notNull(),
    prayerRequest: text("prayerRequest"),
    followUpOk: boolean("followUpOk").default(false).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 }).notNull(),
    readAt: datetime("readAt", { mode: "date", fsp: 3 }),
  },
  table => [index("connectionCards_churchId_idx").on(table.churchId)]
);

/** Outgoing alerts and follow-ups. Sent by the background worker when due. */
export const outboundMessages = mysqlTable(
  "outboundMessages",
  {
    id: int("id").autoincrement().primaryKey(),
    cardId: int("cardId").references(() => connectionCards.id, {
      onDelete: "cascade",
    }),
    channel: mysqlEnum("channel", ["email", "sms"]).notNull(),
    kind: varchar("kind", { length: 40 }).notNull(),
    recipient: varchar("recipient", { length: 254 }).notNull(),
    subject: varchar("subject", { length: 200 }),
    body: text("body").notNull(),
    sendAfter: datetime("sendAfter", { mode: "date", fsp: 3 }).notNull(),
    sentAt: datetime("sentAt", { mode: "date", fsp: 3 }),
    attempts: int("attempts").default(0).notNull(),
    lastError: varchar("lastError", { length: 300 }),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 }).notNull(),
  },
  table => [index("outboundMessages_due_idx").on(table.sentAt, table.sendAfter)]
);

/** Member-posted Want Ads (jobs, looking for, for sale, services). Shown only after the owner approves. */
export const wantAds = mysqlTable(
  "wantAds",
  {
    id: int("id").autoincrement().primaryKey(),
    churchId: int("churchId")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    category: mysqlEnum("category", ["job", "looking", "sale", "service"]).notNull(),
    title: varchar("title", { length: 120 }).notNull(),
    details: text("details").notNull(),
    price: varchar("price", { length: 40 }),
    contactName: varchar("contactName", { length: 120 }).notNull(),
    contactEmail: varchar("contactEmail", { length: 254 }),
    contactPhone: varchar("contactPhone", { length: 40 }),
    tithePledge: boolean("tithePledge").default(false).notNull(),
    status: mysqlEnum("status", ["pending", "approved", "removed"]).default("pending").notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 }).notNull(),
    approvedAt: datetime("approvedAt", { mode: "date", fsp: 3 }),
    expiresAt: datetime("expiresAt", { mode: "date", fsp: 3 }),
    /** Last time a member used "Report this ad". Cleared when the owner keeps the ad. */
    reportedAt: datetime("reportedAt", { mode: "date", fsp: 3 }),
    reportCount: int("reportCount").default(0).notNull(),
  },
  table => [index("wantAds_church_status_idx").on(table.churchId, table.status)]
);

/** Binary image bytes (up to 16 MB per row; the app caps photos far smaller). */
const mediumBlob = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "mediumblob",
});

/** Up to 3 compressed JPEG photos per Want Ad. Deleted with the ad. */
export const adPhotos = mysqlTable(
  "adPhotos",
  {
    id: int("id").autoincrement().primaryKey(),
    adId: int("adId")
      .notNull()
      .references(() => wantAds.id, { onDelete: "cascade" }),
    position: int("position").notNull(),
    data: mediumBlob("data").notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 }).notNull(),
  },
  table => [index("adPhotos_ad_idx").on(table.adId)]
);

/** Phones running the LifeLine app that allowed church alerts. Token only; no names. */
export const pushDevices = mysqlTable(
  "pushDevices",
  {
    id: int("id").autoincrement().primaryKey(),
    churchId: int("churchId")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    token: varchar("token", { length: 255 }).notNull().unique(),
    platform: mysqlEnum("platform", ["ios", "android"]).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 }).notNull(),
    lastSeenAt: datetime("lastSeenAt", { mode: "date", fsp: 3 }).notNull(),
  },
  table => [index("pushDevices_church_idx").on(table.churchId)]
);

/** Alerts sent to the congregation's phones, newest first in the workspace. */
export const pushAlerts = mysqlTable(
  "pushAlerts",
  {
    id: int("id").autoincrement().primaryKey(),
    churchId: int("churchId")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 80 }).notNull(),
    body: varchar("body", { length: 240 }).notNull(),
    sentBy: varchar("sentBy", { length: 254 }).notNull(),
    delivered: int("delivered").default(0).notNull(),
    failed: int("failed").default(0).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 }).notNull(),
  },
  table => [index("pushAlerts_church_idx").on(table.churchId)]
);

/** Texts and voicemails sent to the church prayer line, (866) 655-PRAY. Seen only by church leaders. */
export const prayerMessages = mysqlTable(
  "prayerMessages",
  {
    id: int("id").autoincrement().primaryKey(),
    churchId: int("churchId")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    kind: mysqlEnum("kind", ["text", "voicemail"]).notNull(),
    fromNumber: varchar("fromNumber", { length: 32 }).notNull(),
    body: text("body"),
    callSid: varchar("callSid", { length: 64 }),
    recordingUrl: varchar("recordingUrl", { length: 500 }),
    recordingSeconds: int("recordingSeconds"),
    /** Who it is for: "prayer" or "office" (recorded menus), or "team" (the first prayer line menu). */
    desk: varchar("desk", { length: 20 }).default("team").notNull(),
    status: mysqlEnum("status", ["new", "prayed"]).default("new").notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 }).notNull(),
  },
  table => [
    index("prayerMessages_church_idx").on(table.churchId, table.createdAt),
    index("prayerMessages_call_idx").on(table.callSid),
  ]
);

/** Leaders and paid volunteers who check in and out with the LifeLine app. PIN is stored hashed only. */
export const staffMembers = mysqlTable(
  "staffMembers",
  {
    id: int("id").autoincrement().primaryKey(),
    churchId: int("churchId")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 120 }).notNull(),
    role: mysqlEnum("role", ["leader", "paid_volunteer"]).notNull(),
    pinHash: varchar("pinHash", { length: 64 }).notNull(),
    active: boolean("active").default(true).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 }).notNull(),
  },
  table => [
    index("staffMembers_church_idx").on(table.churchId),
    index("staffMembers_pin_idx").on(table.churchId, table.pinHash),
  ]
);

/** Each check-in or check-out: server timestamp plus the phone's location at that moment. */
export const staffCheckins = mysqlTable(
  "staffCheckins",
  {
    id: int("id").autoincrement().primaryKey(),
    churchId: int("churchId")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    staffId: int("staffId")
      .notNull()
      .references(() => staffMembers.id, { onDelete: "cascade" }),
    kind: mysqlEnum("kind", ["in", "out"]).notNull(),
    latitude: varchar("latitude", { length: 20 }).notNull(),
    longitude: varchar("longitude", { length: 20 }).notNull(),
    accuracyMeters: int("accuracyMeters"),
    /** Distance from the church's saved check-in spot, if one was set at the time. */
    distanceMeters: int("distanceMeters"),
    onSite: boolean("onSite"),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 }).notNull(),
  },
  table => [
    index("staffCheckins_church_idx").on(table.churchId, table.createdAt),
    index("staffCheckins_staff_idx").on(table.staffId, table.createdAt),
  ]
);


/** Prayer requests members share in the app. Nothing shows on the wall until a leader approves it. */
export const prayerWall = mysqlTable(
  "prayerWall",
  {
    id: int("id").autoincrement().primaryKey(),
    churchId: int("churchId")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    /** Null = shown as "A WholeLife member". */
    displayName: varchar("displayName", { length: 80 }),
    body: text("body").notNull(),
    /** Only leaders see this. */
    phone: varchar("phone", { length: 40 }),
    audience: mysqlEnum("audience", ["wall", "leaders"]).default("wall").notNull(),
    status: mysqlEnum("status", ["pending", "approved", "removed"]).default("pending").notNull(),
    prayCount: int("prayCount").default(0).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 }).notNull(),
    approvedAt: datetime("approvedAt", { mode: "date", fsp: 3 }),
    expiresAt: datetime("expiresAt", { mode: "date", fsp: 3 }),
  },
  table => [index("prayerWall_church_status_idx").on(table.churchId, table.status)]
);

/** "I'm coming" sign-ups for events in the bulletin. Names are seen only by leaders. */
export const eventSignups = mysqlTable(
  "eventSignups",
  {
    id: int("id").autoincrement().primaryKey(),
    churchId: int("churchId")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    /** Date + title, so a sign-up stays with its event when the bulletin is republished. */
    eventKey: varchar("eventKey", { length: 190 }).notNull(),
    eventTitle: varchar("eventTitle", { length: 160 }).notNull(),
    eventDate: varchar("eventDate", { length: 10 }).notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    phone: varchar("phone", { length: 40 }),
    partySize: int("partySize").default(1).notNull(),
    note: varchar("note", { length: 300 }),
    /** Lets the phone that signed up change or cancel, with no account. */
    tokenHash: varchar("tokenHash", { length: 64 }).notNull().unique(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 }).notNull(),
  },
  table => [index("eventSignups_church_event_idx").on(table.churchId, table.eventDate)]
);

/** Group chats for ministries. Only people the church adds can open them. */
export const chatGroups = mysqlTable(
  "chatGroups",
  {
    id: int("id").autoincrement().primaryKey(),
    churchId: int("churchId")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 80 }).notNull(),
    description: varchar("description", { length: 200 }).default("").notNull(),
    /** Everyone with a chat code is in this group. */
    everyone: boolean("everyone").default(false).notNull(),
    /** Only the group's leaders can post. */
    leadersPost: boolean("leadersPost").default(false).notNull(),
    sort: int("sort").default(0).notNull(),
  },
  table => [uniqueIndex("chatGroups_church_name").on(table.churchId, table.name)]
);
export const chatPeople = mysqlTable(
  "chatPeople",
  {
    id: int("id").autoincrement().primaryKey(),
    churchId: int("churchId")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 120 }).notNull(),
    /** Null until the church gives this person a code. The code itself is never stored. */
    codeHash: varchar("codeHash", { length: 64 }),
    active: boolean("active").default(true).notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 }).notNull(),
  },
  table => [
    uniqueIndex("chatPeople_church_name").on(table.churchId, table.name),
    uniqueIndex("chatPeople_church_code").on(table.churchId, table.codeHash),
  ]
);
export const chatMembers = mysqlTable(
  "chatMembers",
  {
    groupId: int("groupId")
      .notNull()
      .references(() => chatGroups.id, { onDelete: "cascade" }),
    personId: int("personId")
      .notNull()
      .references(() => chatPeople.id, { onDelete: "cascade" }),
    leader: boolean("leader").default(false).notNull(),
  },
  table => [primaryKey({ columns: [table.groupId, table.personId] })]
);
/** personId 0 is the church owner, who signs in with Google instead of a code. */
export const chatMessages = mysqlTable(
  "chatMessages",
  {
    id: int("id").autoincrement().primaryKey(),
    groupId: int("groupId")
      .notNull()
      .references(() => chatGroups.id, { onDelete: "cascade" }),
    personId: int("personId").notNull(),
    authorName: varchar("authorName", { length: 120 }).notNull(),
    kind: mysqlEnum("kind", ["message", "cover", "availability"]).default("message").notNull(),
    body: text("body").notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 }).notNull(),
    reportedAt: datetime("reportedAt", { mode: "date", fsp: 3 }),
    removedAt: datetime("removedAt", { mode: "date", fsp: 3 }),
  },
  table => [index("chatMessages_group_idx").on(table.groupId, table.id)]
);
export const chatAnswers = mysqlTable(
  "chatAnswers",
  {
    messageId: int("messageId")
      .notNull()
      .references(() => chatMessages.id, { onDelete: "cascade" }),
    personId: int("personId").notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    answer: mysqlEnum("answer", ["yes", "no", "maybe"]).notNull(),
  },
  table => [primaryKey({ columns: [table.messageId, table.personId] })]
);

/** People who agreed to get texts from the church's text number. Seen only by approved leaders. */
export const servingContacts = mysqlTable(
  "servingContacts",
  {
    id: int("id").autoincrement().primaryKey(),
    churchId: int("churchId")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 120 }).notNull(),
    /** Other names the schedule uses for this person, separated by commas. */
    alsoListedAs: varchar("alsoListedAs", { length: 200 }).default("").notNull(),
    phone: varchar("phone", { length: 20 }).notNull(),
    /** What they agreed to get: Monday serving reminders, and/or church news and prayer. */
    serving: boolean("serving").default(true).notNull(),
    news: boolean("news").default(false).notNull(),
    agreedHow: mysqlEnum("agreedHow", ["web", "in_person"]).notNull(),
    agreedAt: datetime("agreedAt", { mode: "date", fsp: 3 }).notNull(),
  },
  table => [uniqueIndex("servingContacts_church_name").on(table.churchId, table.name)]
);

/** Texts people send back to the church's text number. Nobody's phone is notified; leaders read them in LifeLine. */
export const textReplies = mysqlTable(
  "textReplies",
  {
    id: int("id").autoincrement().primaryKey(),
    churchId: int("churchId")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    phone: varchar("phone", { length: 32 }).notNull(),
    name: varchar("name", { length: 120 }).default("").notNull(),
    body: text("body").notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 }).notNull(),
  },
  table => [index("textReplies_church_idx").on(table.churchId, table.createdAt)]
);

/** Recorded prayers (Mondays and Fridays). The sound file is kept here; the app caps its size. */
export const voicePrayers = mysqlTable(
  "voicePrayers",
  {
    id: int("id").autoincrement().primaryKey(),
    churchId: int("churchId")
      .notNull()
      .references(() => churches.id, { onDelete: "cascade" }),
    title: varchar("title", { length: 120 }).notNull(),
    speaker: varchar("speaker", { length: 120 }).notNull(),
    mime: varchar("mime", { length: 40 }).notNull(),
    seconds: int("seconds").default(0).notNull(),
    data: mediumBlob("data").notNull(),
    createdAt: datetime("createdAt", { mode: "date", fsp: 3 }).notNull(),
  },
  table => [index("voicePrayers_church_idx").on(table.churchId, table.createdAt)]
);

/** Short YouTube moments for the front page. Each has a weekday (0 is Sunday); those sharing a day take turns by week. */
export const homeClips = mysqlTable("homeClips", {
  id: int("id").autoincrement().primaryKey(),
  churchId: int("churchId")
    .notNull()
    .references(() => churches.id, { onDelete: "cascade" }),
  position: int("position").notNull(),
  videoId: varchar("videoId", { length: 16 }).notNull(),
  startAt: int("startAt").notNull(),
  endAt: int("endAt").notNull(),
  title: varchar("title", { length: 80 }).notNull(),
  day: int("day").default(3).notNull(),
});
