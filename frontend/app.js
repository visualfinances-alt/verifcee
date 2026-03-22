// frontend/app.js
const API = "";
let SESSION = localStorage.getItem("vc_session") || null;
let currentAnalysisId = null;
let selectedFile = null;

const STEPS = [
  "Extraction du texte PDF…",
  "Détection du type CEE (PAC / Isolation / Chauffage)…",
  "Analyse de conformité IA…",
  "Vérification SIRET et RGE…",
  "Calcul du score pondéré…",
];

async function requestMagicLink() {
  const email = document.getElementById("email-input")?.value.trim();
  if (!email || !email.includes("@")) return showAuthMsg("Email invalide.", "error");
  const btn = document.querySelector(".auth-form .btn-primary");
  btn.disabled = true;
  btn.textContent = "Envoi…";
  const res  = await fetch("/api/auth/request", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
  const data = await res.json();
  btn.disabled = false;
  btn.textContent = "Recevoir mon lien";
  if (data.success) {
    showAuthMsg("✓ Lien envoyé ! Vérifiez votre boîte email.", "success");
  } else {
    showAuthMsg(data.error || "Erreur d'envoi.", "error");
  }
}

function showAuthMsg(msg, type) {
  const el = document.getElementById("auth-message");
  if (!el) return;
  el.textContent = msg;
  el.className = `auth-message ${type}`;
  el.style.display = "block";
}

async function checkSession() {
  const params = new URLSearchParams(window.location.search);
  const urlSession = params.get("session");
  if (urlSession) {
    SESSION = urlSession;
    localStorage.setItem("vc_session", urlSession);
    window.history.replaceState({}, "", window.location.pathname);
  }
  if (!SESSION) return null;
  const res = await fetch("/api/auth/me", {
    headers: { "x-session-token": SESSION },
  });
  if (!res.ok) {
    SESSION = null;
    localStorage.removeItem("vc_session");
    return null;
  }
  return await res.json();
}

async function logout() {
  if (SESSION) {
    await fetch("/api/auth/logout", {
      method: "POST", headers: { "x-session-token": SESSION },
    }).catch(() => {});
  }
  SESSION = null;
  localStorage.removeItem("vc_session");
  window.location.href = "/";
}

function setupDropzone() {
  const dz = document.getElementById("dropzone");
  const fi = document.getElementById("file-input");
  if (!dz) return;
  dz.addEventListener("dragover", e => {
    e.preventDefault();
    dz.style.borderColor = "var(--accent)";
  });
  dz.addEventListener("dragleave", () => { dz.style.borderColor = ""; });
  dz.addEventListener("drop", e => {
    e.preventDefault();
    dz.style.borderColor = "";
    if (e.dataTransfer.files[0]) setFile(e.dataTransfer.files[0]);
  });
  fi.addEventListener("change", () => { if (fi.files[0]) setFile(fi.files[0]); });
}

function setFile(f) {
  if (f.type !== "application/pdf") return alert("Seuls les PDF sont acceptés.");
  if (f.size > 20 * 1024 * 1024) return alert("Fichier trop lourd (max 20 Mo).");
  selectedFile = f;
  document.getElementById("file-name").textContent = f.name;
  document.getElementById("file-size").textContent = fmtSize(f.size);
  document.getElementById("file-info").style.display = "flex";
  document.getElementById("btn-analyze").disabled = false;
}

function clearFile() {
  selectedFile = null;
  document.getElementById("file-input").value = "";
  document.getElementById("file-info").style.display = "none";
  document.getElementById("btn-analyze").disabled = true;
}

async function analyze() {
  if (!selectedFile || !SESSION) return;
  showLoader(true);
  let i = 0;
  const ticker = setInterval(() => {
    i = (i + 1) % STEPS.length;
    document.getElementById("loader-step").textContent = STEPS[i];
  }, 2000);
  try {
    const form = new FormData();
    form.append("document", selectedFile);
    const res  = await fetch("/api/analyze", {
      method: "POST",
      headers: { "x-session-token": SESSION },
      body: form,
    });
    const data = await res.json();
    clearInterval(ticker);
    showLoader(false);
    if (!res.ok) {
      if (res.status === 429) {
        alert(`Quota atteint (${data.quota.used}/${data.quota.limit}). Upgradez votre plan.`);
        document.getElementById("pricing").scrollIntoView({ behavior: "smooth" });
        return;
      }
      return alert(data.error || "Erreur lors de l'analyse.");
    }
    currentAnalysisId = data.id;
    renderResult(data.result, data.filename, data.quota);
    document.getElementById("result-section").style.display = "block";
    document.getElementById("result-section").scrollIntoView({ behavior: "smooth" });
    clearFile();
    updateQuotaBar(data.quota);
  } catch (err) {
    clearInterval(ticker);
    showLoader(false);
    alert("Erreur réseau : " + err.message);
  }
}

function reanalyze() {
  document.getElementById("result-section").style.display = "none";
  document.getElementById("upload-section").scrollIntoView({ behavior: "smooth" });
}

async function downloadPDF() {
  if (!currentAnalysisId) return;
  const btn = document.getElementById("btn-pdf");
  btn.textContent = "⏳ Génération…";
  btn.disabled = true;
  try {
    const res = await fetch(`/api/analyses/${currentAnalysisId}/pdf`, {
      headers: { "x-session-token": SESSION },
    });
    if (!res.ok) throw new Error("Erreur PDF.");
    const blob = await res.blob();
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement("a");
    a.href = url; a.download = "rapport-verifcee.pdf"; a.click();
    URL.revokeObjectURL(url);
  } catch (err) {
    alert("Erreur : " + err.message);
  } finally {
    btn.textContent = "📄 Rapport PDF";
    btn.disabled = false;
  }
}

function renderResult(r, filename, quota) {
  document.getElementById("result-file").innerHTML = `📄 <strong>${filename}</strong>`;
  const score = r.score;
  const circ  = 326.7;
  const color = score >= 75 ? "var(--ok)" : score >= 50 ? "var(--warn)" : "var(--danger)";
  const arc   = document.getElementById("score-arc");
  arc.style.stroke = color;
  setTimeout(() => {
    arc.setAttribute("stroke-dashoffset", circ - (score / 100) * circ);
  }, 80);
  document.getElementById("score-number").textContent = score;
  document.getElementById("score-number").style.color = color;
  document.getElementById("score-type").textContent   = r.typeCEE || "";
  document.getElementById("score-status").textContent =
    score >= 75 ? "✅ Dossier conforme" : score >= 50 ? "⚠️ À corriger" : "❌ Non conforme";
  const rc = { Faible:"var(--ok)", Modéré:"var(--warn)", Élevé:"var(--danger)", Critique:"var(--danger)" };
  document.getElementById("score-risque").innerHTML =
    `Risque : <strong style="color:${rc[r.risque_rejet]||"#888"}">${r.risque_rejet}</strong>`;
  document.getElementById("result-stats").innerHTML = `
    <div class="rs-item d"><div class="rs-val">${r.erreurs_critiques.length}</div><div class="rs-lbl">Erreurs critiques</div></div>
    <div class="rs-item w"><div class="rs-val">${r.anomalies.length}</div><div class="rs-lbl">Anomalies</div></div>
    <div class="rs-item o"><div class="rs-val">${r.elements_conformes.length}</div><div class="rs-lbl">Éléments conformes</div></div>
  `;
  renderList("erreurs-list",  r.erreurs_critiques,  "Aucune erreur critique ✓");
  renderList("anomalies-list", r.anomalies,          "Aucune anomalie ✓");
  renderList("conformes-list", r.elements_conformes, "Aucun élément identifié");
  document.getElementById("resume-box").textContent = r.resume;
  if (quota) {
    document.getElementById("quota-info").textContent =
      `Quota : ${quota.used} / ${quota.limit} analyses ce mois (plan ${quota.plan})`;
  }
}

function renderList(id, items, emptyMsg) {
  document.getElementById(id).innerHTML = items.length
    ? items.map(e => `<li>${e}</li>`).join("")
    : `<li style="color:var(--text3);font-style:italic">${emptyMsg}</li>`;
}

async function subscribe(plan) {
  if (!SESSION) {
    document.getElementById("upload-section").scrollIntoView({ behavior: "smooth" });
    return;
  }
  const res  = await fetch("/api/stripe/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-session-token": SESSION },
    body: JSON.stringify({ plan }),
  });
  const data = await res.json();
  if (data.url) window.location.href = data.url;
}

async function manageStripe() {
  const res  = await fetch("/api/stripe/portal", {
    method: "POST", headers: { "x-session-token": SESSION },
  });
  const data = await res.json();
  if (data.url) window.location.href = data.url;
  else alert(data.error || "Aucun abonnement actif.");
}

async function initDashboard() {
  const user = await checkSession();
  if (!user) return window.location.href = "/?error=non_connecte";
  document.getElementById("nav-email").textContent  = user.email;
  document.getElementById("user-avatar").textContent = user.email[0].toUpperCase();
  document.getElementById("user-email").textContent  = user.email;
  document.getElementById("user-plan").textContent   = (user.plan || "free").toUpperCase();
  const pct = Math.round((user.analyses_used / user.analyses_limit) * 100);
  document.getElementById("quota-fill").style.width      = `${Math.min(100, pct)}%`;
  document.getElementById("quota-fill").style.background = pct >= 90 ? "var(--danger)" : "var(--accent)";
  document.getElementById("quota-numbers").textContent   = `${user.analyses_used} / ${user.analyses_limit}`;
  document.getElementById("quota-reset").textContent     =
    `Reset : ${new Date(user.quota_reset_at).toLocaleDateString("fr-FR")}`;
  loadAnalyses();
  renderCurrentPlan(user);
  renderPricingDash(user.plan);
}

async function loadAnalyses() {
  const res  = await fetch("/api/analyses", { headers: { "x-session-token": SESSION } });
  const list = await res.json();
  const container = document.getElementById("analyses-list");
  const statsEl   = document.getElementById("dash-stats");
  if (!list.length) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">📂</div>
        <h3>Aucune analyse</h3>
        <p>Vos analyses apparaîtront ici</p>
        <a href="/" class="btn-primary" style="margin-top:16px;display:inline-block">Analyser un dossier</a>
      </div>`;
    statsEl.innerHTML = "";
    return;
  }
  const avg = Math.round(list.reduce((s, r) => s + r.score, 0) / list.length);
  statsEl.innerHTML = `
    <div class="dash-stat"><div class="dash-stat-val">${list.length}</div><div class="dash-stat-lbl">Total</div></div>
    <div class="dash-stat"><div class="dash-stat-val" style="color:var(--accent)">${avg}/100</div><div class="dash-stat-lbl">Moyenne</div></div>
    <div class="dash-stat"><div class="dash-stat-val" style="color:var(--ok)">${list.filter(r => r.score >= 75).length}</div><div class="dash-stat-lbl">Conformes</div></div>
  `;
  container.innerHTML = list.map(r => {
    const cl = r.score >= 75 ? "hi" : r.score >= 50 ? "md" : "lo";
    const dt = new Date(r.created_at).toLocaleDateString("fr-FR");
    return `
      <div class="analysis-row" onclick="openAnalysis('${r.id}')">
        <div class="ar-score ${cl}">${r.score}</div>
        <div class="ar-info">
          <div class="ar-filename">${r.filename}</div>
          <div class="ar-meta">${r.type_cee || "—"} · ${dt}</div>
        </div>
        <span class="ar-risque ${r.risque_rejet}">${r.risque_rejet || "—"}</span>
        <div class="ar-actions">
          <button class="btn-secondary" style="padding:7px 12px;font-size:12px"
            onclick="event.stopPropagation();downloadAnalysisPDF('${r.id}')">PDF</button>
        </div>
      </div>`;
  }).join("");
}

async function openAnalysis(id) {
  const res  = await fetch(`/api/analyses/${id}`, { headers: { "x-session-token": SESSION } });
  const data = await res.json();
  document.getElementById("tab-analyses").style.display   = "none";
  document.getElementById("analysis-detail").style.display = "block";
  currentAnalysisId = id;
  const r = data.result;
  const score = r.score;
  const color = score >= 75 ? "var(--ok)" : score >= 50 ? "var(--warn)" : "var(--danger)";
  document.getElementById("detail-content").innerHTML = `
    <div class="result-card" style="border:none;background:transparent">
      <div class="score-block" style="background:var(--card);border:1px solid var(--border);border-radius:var(--rl);margin-bottom:16px;padding:24px">
        <div class="score-wrap">
          <svg class="score-svg" viewBox="0 0 120 120">
            <circle cx="60" cy="60" r="52" class="score-track"/>
            <circle cx="60" cy="60" r="52" class="score-fill"
              stroke="${color}" stroke-dasharray="326.7"
              stroke-dashoffset="${326.7 - (score / 100) * 326.7}"/>
          </svg>
          <div class="score-center">
            <div class="score-number" style="color:${color}">${score}</div>
            <div class="score-label">/100</div>
          </div>
        </div>
        <div class="score-meta">
          <div class="score-type">${data.type_cee || "CEE"}</div>
          <div class="score-status">${score >= 75 ? "✅ Conforme" : score >= 50 ? "⚠️ À corriger" : "❌ Non conforme"}</div>
          <div class="ar-filename" style="margin-top:8px">${data.filename}</div>
          <button class="btn-secondary" style="margin-top:12px;padding:8px 14px;font-size:13px"
            onclick="downloadAnalysisPDF('${id}')">📄 Rapport PDF</button>
        </div>
      </div>
      ${detailBlock("🔴 Erreurs critiques", r.erreurs_critiques, "danger")}
      ${detailBlock("🟠 Anomalies",         r.anomalies,         "warn")}
      ${detailBlock("🟢 Éléments conformes",r.elements_conformes,"ok")}
      <div class="result-block" style="background:var(--card);border:1px solid var(--border);border-radius:var(--rl);padding:20px 24px;margin-top:12px">
        <h3 class="block-title">📋 Résumé</h3>
        <div class="resume-box">${r.resume}</div>
      </div>
    </div>`;
}

function detailBlock(title, items, cls) {
  const li = items.length
    ? items.map(e => `<li>${e}</li>`).join("")
    : `<li style="color:var(--text3);font-style:italic">Aucun élément</li>`;
  return `
    <div class="result-block" style="background:var(--card);border:1px solid var(--border);border-radius:var(--rl);padding:20px 24px;margin-bottom:12px">
      <h3 class="block-title">${title}</h3>
      <ul class="result-list ${cls}">${li}</ul>
    </div>`;
}

function closeDetail() {
  document.getElementById("analysis-detail").style.display = "none";
  document.getElementById("tab-analyses").style.display    = "block";
}

async function downloadAnalysisPDF(id) {
  const res = await fetch(`/api/analyses/${id}/pdf`, { headers: { "x-session-token": SESSION } });
  if (!res.ok) return alert("Erreur génération PDF.");
  const blob = await res.blob();
  const url  = URL.createObjectURL(blob);
  const a    = document.createElement("a");
  a.href = url; a.download = "rapport-verifcee.pdf"; a.click();
  URL.revokeObjectURL(url);
}

function showTab(tab, btn) {
  document.querySelectorAll(".dash-tab").forEach(t => t.style.display = "none");
  document.getElementById("tab-" + tab).style.display = "block";
  document.querySelectorAll(".dash-nav-item").forEach(b => b.classList.remove("active"));
  btn.classList.add("active");
  document.getElementById("analysis-detail").style.display = "none";
}

function renderCurrentPlan(user) {
  document.getElementById("plan-current").innerHTML = `
    <h3>Votre abonnement actuel</h3>
    <div class="plan-badge-lg">${(user.plan || "free").toUpperCase()}</div>
    <p style="color:var(--text2);font-size:14px">${user.analyses_used} / ${user.analyses_limit} analyses ce mois</p>
    <button class="btn-secondary" style="margin-top:16px" onclick="manageStripe()">Gérer via Stripe →</button>`;
}

function renderPricingDash(currentPlan) {
  const plans = [
    { key:"basic",      name:"Basic",      price:"49€/mois",  features:["20 analyses/mois","Score + erreurs","Support email"] },
    { key:"pro",        name:"Pro",        price:"149€/mois", features:["100 analyses/mois","Analyse avancée","Rapport PDF","Support prioritaire"], featured:true },
    { key:"enterprise", name:"Entreprise", price:"Sur devis", features:["Illimité","Accès API","Support dédié"] },
  ];
  document.getElementById("pricing-grid-dash").innerHTML = plans.map(p => `
    <div class="pricing-card ${p.featured ? "featured" : ""}">
      ${p.featured ? '<div class="plan-badge">⭐ Populaire</div>' : ""}
      <div class="plan-name">${p.name}</div>
      <div class="plan-price" style="font-size:28px">${p.price}</div>
      <ul class="plan-features">${p.features.map(f => `<li>✓ ${f}</li>`).join("")}</ul>
      ${currentPlan === p.key
        ? `<button class="btn-plan" disabled style="opacity:.5">Plan actuel</button>`
        : `<button class="btn-plan ${p.featured ? "btn-plan-primary" : ""}" onclick="subscribe('${p.key}')">Choisir</button>`}
    </div>`).join("");
}

function updateQuotaBar(quota) {
  const el = document.getElementById("quota-bar");
  if (!el || !quota) return;
  el.innerHTML = `
    <span class="used">${quota.used} analyses</span>
    <span class="limit">/ ${quota.limit} ce mois · Plan ${quota.plan}</span>`;
}

function showLoader(on) {
  document.getElementById("loader").classList.toggle("on", on);
  if (on) document.getElementById("loader-step").textContent = STEPS[0];
}

function fmtSize(b) {
  if (b < 1024) return b + " o";
  if (b < 1048576) return (b / 1024).toFixed(1) + " Ko";
  return (b / 1048576).toFixed(1) + " Mo";
}

(async function init() {
  if (document.getElementById("upload-box")) {
    const user = await checkSession();
    if (user) {
      document.getElementById("auth-box").style.display   = "none";
      document.getElementById("upload-box").style.display = "block";
      updateQuotaBar({ used: user.analyses_used, limit: user.analyses_limit, plan: user.plan });
      setupDropzone();
    }
  }
  const params = new URLSearchParams(window.location.search);
  if (params.get("error") === "lien_invalide") alert("Lien invalide ou expiré.");
  if (params.get("error") === "non_connecte")  alert("Connectez-vous pour accéder au dashboard.");
})();