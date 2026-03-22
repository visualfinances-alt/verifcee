// backend/server.js
require("dotenv").config();
const express  = require("express");
const cors     = require("cors");
const multer   = require("multer");
const path     = require("path");
const pdfParse = require("pdf-parse");
const { v4: uuidv4 } = require("uuid");

const { analyzeWithClaude }                                       = require("./analyze");
const { sendMagicLink, verifyMagicLink, requireAuth, checkQuota } = require("./auth");
const { createCheckoutSession, createPortalSession, handleWebhook } = require("./stripe");
const { generatePDF }                                             = require("./pdf-report");
const { Users, Analyses, Sessions }                               = require("./db");

const app  = express();
const PORT = process.env.PORT || 3000;

// Stripe webhook — doit recevoir le raw body AVANT express.json()
app.post("/api/stripe/webhook", express.raw({ type: "application/json" }), async (req, res) => {
  try {
    await handleWebhook(req.body, req.headers["stripe-signature"]);
    res.json({ received: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "../frontend")));

const upload = multer({
  storage: multer.memoryStorage(),
  limits:  { fileSize: 20 * 1024 * 1024 },
  fileFilter: (req, file, cb) =>
    file.mimetype === "application/pdf"
      ? cb(null, true)
      : cb(new Error("PDF uniquement.")),
});

// ── AUTH ──────────────────────────────────────────────────────
app.post("/api/auth/request", async (req, res) => {
  const { email } = req.body;
  if (!email || !email.includes("@"))
    return res.status(400).json({ error: "Email invalide." });
  try {
    await sendMagicLink(email.toLowerCase().trim());
    res.json({ success: true, message: "Lien envoyé ! Vérifiez votre boîte email." });
  } catch (err) {
    res.status(500).json({ error: "Impossible d'envoyer l'email : " + err.message });
  }
});

app.get("/api/auth/verify", (req, res) => {
  const result = verifyMagicLink(req.query.token);
  if (!result) return res.redirect("/?error=lien_invalide");
  res.redirect(`/dashboard.html?session=${result.sessionToken}`);
});

app.post("/api/auth/logout", requireAuth, (req, res) => {
  Sessions.delete(req.headers["x-session-token"]);
  res.json({ success: true });
});

app.get("/api/auth/me", requireAuth, (req, res) => {
  const { id, email, plan, analyses_used, analyses_limit, quota_reset_at } = req.user;
  res.json({ id, email, plan, analyses_used, analyses_limit, quota_reset_at });
});

// ── ANALYSE ───────────────────────────────────────────────────
app.post("/api/analyze", requireAuth, checkQuota, upload.single("document"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "Aucun fichier PDF reçu." });
    const { text } = await pdfParse(req.file.buffer);
    if (!text || text.trim().length < 30)
      return res.status(422).json({ error: "PDF vide ou illisible." });

    const analysis = await analyzeWithClaude(text, req.file.originalname);
    const id = uuidv4();
    Analyses.create(id, req.user.id, req.file.originalname, analysis.score, analysis, analysis.typeCEE);
    Users.incrementUsage(req.user.id);

    res.json({
      success: true, id,
      filename: req.file.originalname,
      result:   analysis,
      quota: {
        used:  req.user.analyses_used + 1,
        limit: req.user.analyses_limit,
        plan:  req.user.plan,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/analyses", requireAuth, (req, res) =>
  res.json(Analyses.findByUser(req.user.id))
);

app.get("/api/analyses/:id", requireAuth, (req, res) => {
  const r = Analyses.findById(req.params.id, req.user.id);
  if (!r) return res.status(404).json({ error: "Introuvable." });
  res.json(r);
});

app.get("/api/analyses/:id/pdf", requireAuth, async (req, res) => {
  const r = Analyses.findById(req.params.id, req.user.id);
  if (!r) return res.status(404).json({ error: "Introuvable." });
  try {
    const pdf = await generatePDF({ result: r.result, typeCEE: r.type_cee }, r.filename);
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="rapport-verifcee.pdf"`);
    res.send(pdf);
  } catch (err) {
    res.status(500).json({ error: "Erreur PDF : " + err.message });
  }
});

// ── STRIPE ────────────────────────────────────────────────────
app.get("/api/plans", (req, res) => res.json({
  basic: { name:"Basic", price:49, limit:20, features:["20 analyses/mois","Score + erreurs","Support email"] },
  pro:   { name:"Pro",   price:149, limit:100, features:["100 analyses/mois","Analyse avancée","Rapport PDF","Support prioritaire"] },
  enterprise: { name:"Entreprise", price:null, limit:null, features:["Illimité","Accès API","Support dédié"] },
}));

app.post("/api/stripe/checkout", requireAuth, async (req, res) => {
  const { plan } = req.body;
  if (plan === "enterprise")
    return res.json({ url: "mailto:contact@verifcee.fr?subject=Abonnement Entreprise" });
  try { res.json(await createCheckoutSession(req.user, plan)); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

app.post("/api/stripe/portal", requireAuth, async (req, res) => {
  try { res.json(await createPortalSession(req.user)); }
  catch (err) { res.status(400).json({ error: err.message }); }
});

// ── FALLBACK ──────────────────────────────────────────────────
app.get("*", (req, res) =>
  res.sendFile(path.join(__dirname, "../frontend/index.html"))
);

app.listen(PORT, () => {
  console.log(`\n✅  verifCEE → http://localhost:${PORT}\n`);
});