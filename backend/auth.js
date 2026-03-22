// backend/auth.js
const crypto = require("crypto");
const nodemailer = require("nodemailer");
const { v4: uuidv4 } = require("uuid");
const { Users, MagicLinks, Sessions } = require("./db");

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT) || 587,
  secure: false,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

function generateToken() {
  return crypto.randomBytes(32).toString("hex");
}

async function sendMagicLink(email) {
  let user = await Users.findByEmail(email);
  if (!user) {
    const id = uuidv4();
    await Users.create(id, email);
    user = await Users.findById(id);
  }

  await MagicLinks.cleanup();

  const token = generateToken();
  await MagicLinks.create(token, user.id);

  const link = `${process.env.APP_URL}/api/auth/verify?token=${token}`;

  await transporter.sendMail({
    from: `"verifCEE" <${process.env.SMTP_USER}>`,
    to: email,
    subject: "Votre lien de connexion verifCEE",
    html: `
      <!DOCTYPE html>
      <html>
      <body style="font-family:sans-serif;background:#f5f5f5;margin:0;padding:40px 20px">
        <div style="max-width:480px;margin:0 auto;background:#fff;border-radius:12px;padding:40px">
          <div style="font-size:24px;font-weight:800;margin-bottom:8px">⚡ verifCEE</div>
          <h2 style="margin:0 0 16px">Votre lien de connexion</h2>
          <p style="color:#555;margin-bottom:28px">
            Ce lien est valable <strong>10 minutes</strong> et à usage unique.
          </p>
          <a href="${link}" style="display:inline-block;background:#00F0A0;color:#000;font-weight:700;padding:14px 28px;border-radius:8px;text-decoration:none">
            Se connecter →
          </a>
          <p style="margin-top:28px;font-size:12px;color:#999">
            Si vous n'avez pas demandé ce lien, ignorez cet email.
          </p>
        </div>
      </body>
      </html>
    `,
  });

  return { success: true };
}

async function verifyMagicLink(token) {
  const link = await MagicLinks.find(token);
  if (!link) return null;

  const expires = new Date(link.expires_at + "Z");
  if (expires < new Date()) return null;

  await MagicLinks.markUsed(token);

  const sessionToken = generateToken();
  await Sessions.create(sessionToken, link.user_id);

  const user = await Users.findById(link.user_id);
  return { sessionToken, user };
}

async function requireAuth(req, res, next) {
  const token = req.headers["x-session-token"];
  if (!token) {
    return res.status(401).json({ error: "Non authentifié." });
  }
  const session = await Sessions.find(token);
  if (!session) {
    return res.status(401).json({ error: "Session expirée." });
  }
  req.user = await Users.resetQuotaIfNeeded(session);
  next();
}

async function checkQuota(req, res, next) {
  const { user } = req;
  if (user.analyses_used >= user.analyses_limit) {
    return res.status(429).json({
      error: "Quota mensuel atteint.",
      quota: { used: user.analyses_used, limit: user.analyses_limit, plan: user.plan },
      upgrade_url: `${process.env.APP_URL}/#pricing`,
    });
  }
  next();
}

module.exports = { sendMagicLink, verifyMagicLink, requireAuth, checkQuota };