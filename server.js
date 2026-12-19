const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const PUBLIC = path.join(ROOT, "public");
const DATA_DIR = path.join(ROOT, "data");
const DB_FILE = path.join(DATA_DIR, "db.json");
fs.mkdirSync(DATA_DIR, { recursive: true });

const fresh = () => ({ users: [], matches: [], queue: [] });
function load() {
  try { return JSON.parse(fs.readFileSync(DB_FILE, "utf8")); }
  catch { const d = fresh(); save(d); return d; }
}
let db = load();
function save(d = db) { fs.writeFileSync(DB_FILE, JSON.stringify(d, null, 2)); }

const sessions = new Map();
const ranks = [
  ["Bronze", 0], ["Silver", 900], ["Gold", 1100],
  ["Platinum", 1300], ["Diamond", 1500], ["Master", 1750], ["Legend", 2000]
];
function rankFor(elo) {
  let r = ranks[0][0];
  for (const [name, min] of ranks) if (elo >= min) r = name;
  return r;
}
function publicUser(u) {
  return { id: u.id, username: u.username, elo: u.elo, rank: rankFor(u.elo),
    wins: u.wins, losses: u.losses, games: u.wins + u.losses };
}
function send(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store", "Access-Control-Allow-Origin": "*" });
  res.end(JSON.stringify(data));
}
function cookie(req, name) {
  const part = (req.headers.cookie || "").split(";").map(x => x.trim()).find(x => x.startsWith(name + "="));
  return part ? decodeURIComponent(part.slice(name.length + 1)) : null;
}
function currentUser(req) {
  const token = cookie(req, "subsurf_session");
  const id = token && sessions.get(token);
  return db.users.find(u => u.id === id) || null;
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", c => { raw += c; if (raw.length > 10000) reject(new Error("Requête trop volumineuse")); });
    req.on("end", () => { try { resolve(raw ? JSON.parse(raw) : {}); } catch { reject(new Error("JSON invalide")); } });
    req.on("error", reject);
  });
}
function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return { salt, hash };
}
function verifyPassword(password, u) {
  const candidate = crypto.scryptSync(password, u.salt, 64);
  return crypto.timingSafeEqual(candidate, Buffer.from(u.passwordHash, "hex"));
}
function newSession(res, user) {
  const token = crypto.randomBytes(32).toString("hex");
  sessions.set(token, user.id);
  res.setHeader("Set-Cookie", `subsurf_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=604800`);
}
function cleanQueue() {
  const now = Date.now();
  db.queue = db.queue.filter(q => now - q.createdAt < 120000 && db.users.some(u => u.id === q.userId));
}
function tryMatch() {
  cleanQueue();
  db.queue.sort((a,b) => a.createdAt - b.createdAt);
  while (db.queue.length >= 2) {
    const a = db.queue.shift(), idx = db.queue.findIndex(x => Math.abs(x.elo - a.elo) <= 350);
    if (idx < 0) { db.queue.unshift(a); break; }
    const b = db.queue.splice(idx, 1)[0];
    const ua = db.users.find(u => u.id === a.userId), ub = db.users.find(u => u.id === b.userId);
    if (!ua || !ub) continue;
    const match = { id: crypto.randomUUID(), players: [ua.id, ub.id], status: "awaiting",
      createdAt: Date.now(), reports: {}, winnerId: null };
    db.matches.push(match);
  }
  save();
}
function matchView(m, user) {
  const opponentId = m.players.find(id => id !== user.id);
  const opponent = db.users.find(u => u.id === opponentId);
  return { id: m.id, status: m.status, createdAt: m.createdAt,
    opponent: opponent ? publicUser(opponent) : null,
    myReport: m.reports[user.id] || null,
    opponentReported: Boolean(m.reports[opponentId]),
    winnerId: m.winnerId,
    result: m.status === "finished" ? (m.winnerId === user.id ? "win" : "loss") : null };
}
function updateRating(winner, loser) {
  const expected = 1 / (1 + Math.pow(10, (loser.elo - winner.elo) / 400));
  const delta = Math.max(8, Math.round(32 * (1 - expected)));
  winner.elo += delta; loser.elo = Math.max(0, loser.elo - delta);
  winner.wins++; loser.losses++;
}
async function route(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const p = url.pathname;
  if (req.method === "OPTIONS") { res.writeHead(204, { "Access-Control-Allow-Origin":"*", "Access-Control-Allow-Headers":"Content-Type", "Access-Control-Allow-Methods":"GET,POST,DELETE,OPTIONS" }); return res.end(); }
  if (p.startsWith("/api/")) {
    try {
      if (req.method === "POST" && p === "/api/register") {
        const { username, password } = await readBody(req);
        const name = String(username || "").trim();
        if (!/^[a-zA-Z0-9_]{3,16}$/.test(name)) return send(res, 400, { error: "Pseudo : 3 à 16 caractères (lettres, chiffres, _)." });
        if (typeof password !== "string" || password.length < 8) return send(res, 400, { error: "Mot de passe : 8 caractères minimum." });
        if (db.users.some(u => u.username.toLowerCase() === name.toLowerCase())) return send(res, 409, { error: "Ce pseudo est déjà utilisé." });
        const pw = hashPassword(password);
        const user = { id: crypto.randomUUID(), username: name, salt: pw.salt, passwordHash: pw.hash, elo: 1000, wins: 0, losses: 0, createdAt: Date.now() };
        db.users.push(user); save(); newSession(res, user); return send(res, 201, { user: publicUser(user) });
      }
      if (req.method === "POST" && p === "/api/login") {
        const { username, password } = await readBody(req);
        const user = db.users.find(u => u.username.toLowerCase() === String(username || "").trim().toLowerCase());
        if (!user || typeof password !== "string" || !verifyPassword(password, user)) return send(res, 401, { error: "Identifiants incorrects." });
        newSession(res, user); return send(res, 200, { user: publicUser(user) });
      }
      if (req.method === "POST" && p === "/api/logout") {
        const token = cookie(req, "subsurf_session"); if (token) sessions.delete(token);
        res.setHeader("Set-Cookie", "subsurf_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0");
        return send(res, 200, { ok: true });
      }
      const user = currentUser(req);
      if (p === "/api/me" && req.method === "GET") return send(res, 200, { user: user ? publicUser(user) : null });
      if (!user) return send(res, 401, { error: "Connecte-toi pour continuer." });

      if (p === "/api/leaderboard" && req.method === "GET") {
        return send(res, 200, { players: [...db.users].sort((a,b) => b.elo-a.elo).slice(0,50).map(publicUser) });
      }
      if (p === "/api/profile" && req.method === "GET") {
        const history = db.matches.filter(m => m.status === "finished" && m.players.includes(user.id))
          .sort((a,b) => b.finishedAt-a.finishedAt).slice(0,20).map(m => {
            const opponent = db.users.find(u => u.id === m.players.find(id => id !== user.id));
            return { id:m.id, result:m.winnerId===user.id?"Victoire":"Défaite", opponent:opponent?.username || "Joueur", finishedAt:m.finishedAt };
          });
        return send(res, 200, { user: publicUser(user), history });
      }
      if (p === "/api/queue" && req.method === "POST") {
        cleanQueue();
        if (db.matches.some(m => m.status !== "finished" && m.players.includes(user.id))) return send(res, 409, { error: "Tu as déjà un match en cours." });
        if (!db.queue.some(q => q.userId === user.id)) db.queue.push({ userId:user.id, elo:user.elo, createdAt:Date.now() });
        tryMatch(); return send(res, 200, { queued:true });
      }
      if (p === "/api/queue" && req.method === "DELETE") {
        db.queue = db.queue.filter(q => q.userId !== user.id); save(); return send(res, 200, { ok:true });
      }
      if (p === "/api/status" && req.method === "GET") {
        tryMatch();
        const match = [...db.matches].reverse().find(m => m.status !== "finished" && m.players.includes(user.id));
        const queued = db.queue.some(q => q.userId === user.id);
        return send(res, 200, { queued, match: match ? matchView(match,user) : null });
      }
      const reportMatch = p.match(/^\/api\/matches\/([a-f0-9-]+)\/report$/);
      if (reportMatch && req.method === "POST") {
        const match = db.matches.find(m => m.id === reportMatch[1] && m.players.includes(user.id));
        if (!match) return send(res, 404, { error:"Match introuvable." });
        if (match.status === "finished") return send(res, 409, { error:"Ce match est déjà terminé." });
        const { outcome } = await readBody(req);
        if (!["win","loss"].includes(outcome)) return send(res,400,{error:"Résultat invalide."});
        match.reports[user.id] = outcome;
        const otherId = match.players.find(id => id !== user.id);
        if (match.reports[otherId]) {
          // Each player reports from their own perspective:
          // one "win" and one "loss" means they agree on the winner.
          if (match.reports[otherId] !== outcome) {
            match.status = "finished";
            match.winnerId = outcome === "win" ? user.id : otherId;
            const winner = db.users.find(u => u.id === match.winnerId);
            const loser = db.users.find(u => u.id !== match.winnerId && match.players.includes(u.id));
            updateRating(winner, loser); match.finishedAt = Date.now();
          } else {
            match.status = "disputed"; match.finishedAt = Date.now();
          }
        }
        save(); return send(res,200,{ match:matchView(match,user) });
      }
      if (p === "/api/status" && req.method === "GET") return send(res,200,{queued:false,match:null});
      return send(res,404,{error:"Route API inconnue."});
    } catch (e) { return send(res,400,{error:e.message || "Erreur serveur."}); }
  }
  let file = p === "/" ? "index.html" : path.normalize(decodeURIComponent(p)).replace(/^([/\\])+/, "");
  const full = path.join(PUBLIC, file);
  if (!full.startsWith(PUBLIC) || !fs.existsSync(full) || fs.statSync(full).isDirectory()) {
    res.writeHead(404); return res.end("Not found");
  }
  const ext = path.extname(full);
  const types = { ".html":"text/html; charset=utf-8", ".css":"text/css; charset=utf-8", ".js":"text/javascript; charset=utf-8", ".svg":"image/svg+xml" };
  res.writeHead(200, { "Content-Type":types[ext] || "application/octet-stream" });
  fs.createReadStream(full).pipe(res);
}
http.createServer(route).listen(PORT, () => console.log(`Subsurf lancé : http://localhost:${PORT}`));
