// backend/pdf-report.js
const htmlPdf = require("html-pdf-node");

function scoreColor(score) {
  if (score >= 75) return "#00C880";
  if (score >= 50) return "#F5B731";
  return "#FF4060";
}

function risqueColor(risque) {
  return { Faible:"#00C880", Modéré:"#F5B731", Élevé:"#FF8C00", Critique:"#FF4060" }[risque] || "#888";
}

function buildHTML(analysis, filename) {
  const { result, typeCEE } = analysis;
  const date = new Date().toLocaleDateString("fr-FR", {
    day: "2-digit", month: "long", year: "numeric",
  });
  const sc = scoreColor(result.score);
  const rc = risqueColor(result.risque_rejet);

  const listItems = (arr, color, icon) =>
    arr.length
      ? arr.map(e => `<li style="margin:6px 0;padding:10px 14px;background:${color}18;border-left:3px solid ${color};border-radius:0 6px 6px 0;font-size:13px">${icon} ${e}</li>`).join("")
      : `<li style="color:#888;font-size:13px;padding:8px 0">Aucun élément</li>`;

  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8"/>
<style>
  * { box-sizing:border-box; margin:0; padding:0; }
  body { font-family:'Helvetica Neue',Arial,sans-serif; color:#1a1a2e; background:#fff; padding:48px; font-size:14px; }
  .header { display:flex; justify-content:space-between; align-items:center; padding-bottom:24px; border-bottom:2px solid #eee; margin-bottom:32px; }
  .logo { font-size:22px; font-weight:800; color:#00C880; }
  .logo span { color:#1a1a2e; }
  .meta { text-align:right; font-size:12px; color:#888; }
  .meta strong { color:#1a1a2e; display:block; font-size:14px; margin-bottom:2px; }
  .score-block { display:flex; align-items:center; gap:32px; background:#f9f9fb; border-radius:12px; padding:28px 32px; margin-bottom:28px; }
  .score-circle { width:100px; height:100px; border-radius:50%; background:conic-gradient(${sc} ${result.score}%, #eee 0); display:flex; align-items:center; justify-content:center; flex-shrink:0; }
  .score-inner { width:76px; height:76px; border-radius:50%; background:#fff; display:flex; flex-direction:column; align-items:center; justify-content:center; }
  .score-val { font-size:26px; font-weight:800; color:${sc}; line-height:1; }
  .score-max { font-size:11px; color:#999; }
  .score-info h2 { font-size:20px; font-weight:700; margin-bottom:8px; }
  .badge { display:inline-block; padding:4px 12px; border-radius:20px; font-size:12px; font-weight:700; background:${rc}20; color:${rc}; border:1px solid ${rc}40; }
  .type-badge { display:inline-block; padding:3px 10px; border-radius:20px; font-size:12px; font-weight:600; background:#00C88015; color:#00C880; border:1px solid #00C88040; margin-right:8px; }
  .section { margin-bottom:24px; }
  .section h3 { font-size:13px; font-weight:700; letter-spacing:.06em; text-transform:uppercase; color:#888; margin-bottom:10px; }
  ul { list-style:none; padding:0; }
  .resume-box { background:#f5f9ff; border-left:3px solid #4A90E2; border-radius:0 8px 8px 0; padding:16px 18px; font-size:14px; line-height:1.65; color:#333; }
  .footer { margin-top:40px; padding-top:20px; border-top:1px solid #eee; display:flex; justify-content:space-between; font-size:11px; color:#bbb; }
  .stats { display:flex; gap:16px; margin-bottom:24px; }
  .stat { flex:1; background:#f9f9fb; border-radius:10px; padding:16px; text-align:center; }
  .stat-val { font-size:22px; font-weight:800; }
  .stat-lbl { font-size:11px; color:#999; margin-top:2px; }
</style>
</head>
<body>
<div class="header">
  <div>
    <div class="logo">⚡ verif<span>CEE</span></div>
    <div style="font-size:12px;color:#888;margin-top:4px">Rapport d'analyse automatique</div>
  </div>
  <div class="meta">
    <strong>${filename}</strong>
    Généré le ${date}
  </div>
</div>

<div class="score-block">
  <div class="score-circle">
    <div class="score-inner">
      <div class="score-val">${result.score}</div>
      <div class="score-max">/100</div>
    </div>
  </div>
  <div class="score-info">
    <div style="margin-bottom:8px">
      <span class="type-badge">${typeCEE}</span>
      <span class="badge">Risque ${result.risque_rejet}</span>
    </div>
    <h2>${result.score >= 75 ? "Dossier conforme" : result.score >= 50 ? "Dossier à corriger" : "Dossier non conforme"}</h2>
  </div>
</div>

<div class="stats">
  <div class="stat"><div class="stat-val" style="color:#FF4060">${result.erreurs_critiques.length}</div><div class="stat-lbl">Erreurs critiques</div></div>
  <div class="stat"><div class="stat-val" style="color:#F5B731">${result.anomalies.length}</div><div class="stat-lbl">Anomalies</div></div>
  <div class="stat"><div class="stat-val" style="color:#00C880">${result.elements_conformes.length}</div><div class="stat-lbl">Éléments conformes</div></div>
</div>

<div class="section">
  <h3>🔴 Erreurs critiques</h3>
  <ul>${listItems(result.erreurs_critiques, "#FF4060", "✗")}</ul>
</div>
<div class="section">
  <h3>🟠 Anomalies</h3>
  <ul>${listItems(result.anomalies, "#F5B731", "⚠")}</ul>
</div>
<div class="section">
  <h3>🟢 Éléments conformes</h3>
  <ul>${listItems(result.elements_conformes, "#00C880", "✓")}</ul>
</div>
<div class="section">
  <h3>📋 Résumé</h3>
  <div class="resume-box">${result.resume}</div>
</div>

<div class="footer">
  <span>verifCEE — Analyse IA automatique</span>
  <span>Document confidentiel · ${date}</span>
</div>
</body>
</html>`;
}

async function generatePDF(analysis, filename) {
  const file = { content: buildHTML(analysis, filename) };
  const options = { format: "A4", margin: { top:"20mm", right:"15mm", bottom:"20mm", left:"15mm" } };
  const buffer = await htmlPdf.generatePdf(file, options);
  return buffer;
}

module.exports = { generatePDF };