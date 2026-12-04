const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const express = require("express");
const multer = require("multer");

const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, "data");
const UPLOAD_DIR = path.join(ROOT, "uploads");

function loadEnvironmentFile() {
  const file = path.join(ROOT, ".env");
  if (!fs.existsSync(file)) return;

  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match || Object.hasOwn(process.env, match[1])) continue;
    process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}

loadEnvironmentFile();

const adminPassword = process.env.ADMIN_PASSWORD;
const sessionSecret = process.env.SESSION_SECRET;
if (!adminPassword || adminPassword.length < 12 || adminPassword.startsWith("replace-this")) {
  throw new Error("Set ADMIN_PASSWORD in .env to a unique password of at least 12 characters.");
}
if (!sessionSecret || sessionSecret.length < 32 || sessionSecret.startsWith("replace-this")) {
  throw new Error("Set SESSION_SECRET in .env to a random secret of at least 32 characters.");
}

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const defaults = JSON.parse(fs.readFileSync(path.join(ROOT, "content-defaults.json"), "utf8"));
const database = new DatabaseSync(path.join(DATA_DIR, "content.sqlite"));
database.exec(`
  CREATE TABLE IF NOT EXISTS site_content (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    content TEXT NOT NULL,
    updated_at TEXT NOT NULL
  )
`);
database.prepare(`
  INSERT OR IGNORE INTO site_content (id, content, updated_at)
  VALUES (1, ?, ?)
`).run(JSON.stringify(defaults), new Date().toISOString());

const savedRow = database.prepare("SELECT content FROM site_content WHERE id = 1").get();
if (!savedRow) throw new Error("Site content is missing from the database.");
const savedContent = JSON.parse(savedRow.content);
const previousNames = new Set([
  "Hope & Dignity",
  "Hope & Dignity Foundation",
  "OM",
  "The OM Foundation",
  "THE OM Foundation"
]);
if (previousNames.has(savedContent.foundation.name)) {
  savedContent.foundation.name = defaults.foundation.name;
  database.prepare("UPDATE site_content SET content = ?, updated_at = ? WHERE id = 1")
    .run(JSON.stringify(savedContent), new Date().toISOString());
}

const app = express();
const port = Number(process.env.PORT || 3000);
const secureCookie = process.env.NODE_ENV === "production";
const cookieName = "hd_admin";
const sessionLifetime = 12 * 60 * 60 * 1000;
const loginAttempts = new Map();

app.disable("x-powered-by");
app.use(express.json({ limit: "1mb" }));
if (process.env.RENDER === "true" || process.env.TRUST_PROXY === "1") {
  app.set("trust proxy", 1);
}

function signExpiry(expiry) {
  return crypto.createHmac("sha256", sessionSecret).update(expiry).digest("hex");
}

function hasValidSession(req) {
  const cookies = req.headers.cookie || "";
  const cookie = cookies.split(";").map((part) => part.trim())
    .find((part) => part.startsWith(`${cookieName}=`));
  if (!cookie) return false;

  const [expiry, signature] = decodeURIComponent(cookie.slice(cookieName.length + 1)).split(".");
  if (!expiry || !signature || !/^\d+$/.test(expiry) || Number(expiry) <= Date.now()) return false;
  const expected = signExpiry(expiry);
  const providedBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  return providedBuffer.length === expectedBuffer.length
    && crypto.timingSafeEqual(providedBuffer, expectedBuffer);
}

function requireAdmin(req, res, next) {
  if (hasValidSession(req)) return next();
  return res.status(401).json({ error: "Please sign in to continue." });
}

function setSessionCookie(res) {
  const expiry = String(Date.now() + sessionLifetime);
  const attributes = [
    `${cookieName}=${encodeURIComponent(`${expiry}.${signExpiry(expiry)}`)}`,
    "HttpOnly",
    "SameSite=Strict",
    "Path=/",
    `Max-Age=${Math.floor(sessionLifetime / 1000)}`
  ];
  if (secureCookie) attributes.push("Secure");
  res.setHeader("Set-Cookie", attributes.join("; "));
}

function clearSessionCookie(res) {
  const attributes = [`${cookieName}=`, "HttpOnly", "SameSite=Strict", "Path=/", "Max-Age=0"];
  if (secureCookie) attributes.push("Secure");
  res.setHeader("Set-Cookie", attributes.join("; "));
}

function enforceSameOrigin(req, res, next) {
  const site = req.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") {
    return res.status(403).json({ error: "This request must come from this website." });
  }
  const origin = req.get("origin");
  if (origin) {
    try {
      const requestOrigin = new URL(`${req.protocol}://${req.get("host")}`).origin;
      if (new URL(origin).origin !== requestOrigin) {
        return res.status(403).json({ error: "This request must come from this website." });
      }
    } catch {
      return res.status(403).json({ error: "Invalid request origin." });
    }
  }
  return next();
}

app.get("/api/content", (_req, res, next) => {
  try {
    const row = database.prepare("SELECT content FROM site_content WHERE id = 1").get();
    if (!row) throw new Error("Site content is missing from the database.");
    res.set("Cache-Control", "no-store").json(JSON.parse(row.content));
  } catch (error) {
    next(error);
  }
});

app.get("/api/admin/session", (req, res) => {
  res.json({ authenticated: hasValidSession(req) });
});

app.post("/api/admin/login", enforceSameOrigin, (req, res) => {
  const now = Date.now();
  const key = req.ip;
  const attempts = loginAttempts.get(key);
  if (attempts && attempts.expiresAt <= now) loginAttempts.delete(key);
  const activeAttempts = loginAttempts.get(key);
  if (activeAttempts && activeAttempts.count >= 10) {
    return res.status(429).json({ error: "Too many sign-in attempts. Please wait 15 minutes and try again." });
  }

  const submittedPassword = typeof req.body?.password === "string" ? req.body.password : "";
  const submittedHash = crypto.createHash("sha256").update(submittedPassword).digest();
  const expectedHash = crypto.createHash("sha256").update(adminPassword).digest();
  if (!crypto.timingSafeEqual(submittedHash, expectedHash)) {
    const current = loginAttempts.get(key);
    if (!current || current.expiresAt <= now) {
      loginAttempts.set(key, { count: 1, expiresAt: now + 15 * 60 * 1000 });
    } else {
      current.count += 1;
    }
    return res.status(401).json({ error: "The password is incorrect." });
  }

  loginAttempts.delete(key);
  setSessionCookie(res);
  return res.json({ authenticated: true });
});

app.post("/api/admin/logout", enforceSameOrigin, requireAdmin, (_req, res) => {
  clearSessionCookie(res);
  res.json({ authenticated: false });
});

function validateContent(template, candidate, field = "content") {
  if (typeof template === "string") {
    if (typeof candidate !== "string" || candidate.length > 5000) {
      throw new Error(`${field} must be text no longer than 5,000 characters.`);
    }
    if (field.endsWith(".image")) {
      if (candidate.startsWith("/uploads/") && /^\/uploads\/[A-Za-z0-9_-]+\.(?:jpe?g|png|gif|webp)$/i.test(candidate)) return;
      try {
        const url = new URL(candidate);
        if (url.protocol === "https:" && !url.username && !url.password) return;
      } catch {
        // Return the validation error below for malformed image URLs.
      }
      throw new Error(`${field} must be an HTTPS image URL or an uploaded image path.`);
    }
    return;
  }

  if (Array.isArray(template)) {
    if (!Array.isArray(candidate) || candidate.length !== template.length) {
      throw new Error(`${field} must keep the existing list structure.`);
    }
    template.forEach((value, index) => validateContent(value, candidate[index], `${field}.${index}`));
    return;
  }

  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
    throw new Error(`${field} must keep the existing object structure.`);
  }
  const expectedKeys = Object.keys(template);
  if (expectedKeys.length !== Object.keys(candidate).length
    || expectedKeys.some((key) => !Object.hasOwn(candidate, key))) {
    throw new Error(`${field} must keep the existing fields.`);
  }
  for (const key of expectedKeys) {
    validateContent(template[key], candidate[key], `${field}.${key}`);
  }
}

app.put("/api/admin/content", enforceSameOrigin, requireAdmin, (req, res, next) => {
  try {
    validateContent(defaults, req.body);
    database.prepare("UPDATE site_content SET content = ?, updated_at = ? WHERE id = 1")
      .run(JSON.stringify(req.body), new Date().toISOString());
    res.json({ saved: true });
  } catch (error) {
    if (error instanceof SyntaxError) return res.status(400).json({ error: "Content must be valid JSON." });
    if (error.message.startsWith("content")) return res.status(400).json({ error: error.message });
    next(error);
  }
});

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, callback) => {
    const supportedTypes = new Set(["image/jpeg", "image/png", "image/gif", "image/webp"]);
    if (!supportedTypes.has(file.mimetype)) {
      return callback(new Error("Choose a JPG, PNG, GIF or WebP image."));
    }
    return callback(null, true);
  }
});

function imageExtension(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "jpg";
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "png";
  if (buffer.length >= 6 && ["GIF87a", "GIF89a"].includes(buffer.toString("ascii", 0, 6))) return "gif";
  if (buffer.length >= 12 && buffer.toString("ascii", 0, 4) === "RIFF"
    && buffer.toString("ascii", 8, 12) === "WEBP") return "webp";
  return null;
}

app.post("/api/admin/upload", enforceSameOrigin, requireAdmin, imageUpload.single("image"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Choose an image to upload." });
  const extension = imageExtension(req.file.buffer);
  if (!extension) return res.status(400).json({ error: "The uploaded file is not a supported image." });
  const filename = `${crypto.randomUUID()}.${extension}`;
  fs.writeFileSync(path.join(UPLOAD_DIR, filename), req.file.buffer, { flag: "wx" });
  return res.json({ url: `/uploads/${filename}` });
});

app.get("/admin", (_req, res) => {
  res.sendFile(path.join(ROOT, "admin.html"));
});

app.use("/uploads", express.static(UPLOAD_DIR, {
  fallthrough: false,
  immutable: true,
  maxAge: "1y",
  dotfiles: "deny",
  setHeaders(res) {
    res.setHeader("X-Content-Type-Options", "nosniff");
  }
}));

app.get("/", (_req, res) => {
  res.sendFile(path.join(ROOT, "index.html"));
});

app.get(
  ["/index.html", "/styles.css", "/script.js", "/favicon.svg", "/manifest.webmanifest", "/admin.css", "/admin.js"],
  (req, res) => {
    res.sendFile(path.join(ROOT, path.basename(req.path)));
  }
);

app.use((error, _req, res, _next) => {
  if (error instanceof SyntaxError && error.status === 400 && Object.hasOwn(error, "body")) {
    return res.status(400).json({ error: "Request body must contain valid JSON." });
  }
  if (error.status === 413) {
    return res.status(413).json({ error: "Request body is too large." });
  }
  if (error instanceof multer.MulterError) {
    const status = error.code === "LIMIT_FILE_SIZE" ? 413 : 400;
    return res.status(status).json({ error: status === 413 ? "Images must be 5 MB or smaller." : error.message });
  }
  if (error.message === "Choose a JPG, PNG, GIF or WebP image.") {
    return res.status(400).json({ error: error.message });
  }
  if (error.status === 404) return res.status(404).send("Not found");
  console.error(error);
  return res.status(500).json({ error: "The server could not complete the request." });
});

app.listen(port, () => {
  console.log(`the OM Foundation website is running at http://localhost:${port}`);
  console.log(`Content editor: http://localhost:${port}/admin`);
});
