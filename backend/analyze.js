// backend/analyze.js
const fetch = require("node-fetch");

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";

function detectTypeCEE(text) {
  if (/pac|pompe.{0,10}chaleur|thermodynami/i.test(text))       return "PAC";
  if (/isol|comble|plancher|toiture|mur|iti|ite/i.test(text))   return "Isolation";
  if (/chauffage|chaudière|poêle|radiateur|fioul|gaz/i.test(text)) return "Chauffage";
  if (/ventilation|vmc|double.{0,5}flux/i.test(text))           return "Ventilation";
  if (/fenêtre|menuiserie|vitrage/i.test(text))                  return "Menuiseries";
  return "Autre";
}

function buildSystemPrompt(typeCEE) {
  const specificRules = {
    PAC: `
- Vérifier COP/SCOP déclaré (min 3.4 pour BAR-TH-104)
- Vérifier puissance calorifique adaptée à la surface
- Vérifier mention remplacement système existant si applicable`,
    Isolation: `
- Vérifier résistance thermique R (min R=3.7 combles, R=3.0 murs)
- Vérifier surface isolée cohérente avec données cadastrales
- Vérifier épaisseur et marque des matériaux`,
    Chauffage: `
- Vérifier rendement chaudière (min 92% GAZ, label Flamme Verte bois)
- Vérifier type de combustible et compatibilité
- Vérifier présence régulateur classe V minimum`,
  };

  return `Tu es un expert CEE (Certificats d'Économies d'Énergie) français.

Type de travaux détecté : ${typeCEE}

Critères d'analyse :
- Cohérence des dates (devis, facture, attestation, travaux)
- Validité et format du SIRET (14 chiffres, entreprise RGE)
- Présence et validité du label RGE
- Présence de l'Attestation sur l'Honneur signée
- Mentions obligatoires (adresse chantier, identité bénéficiaire)
- Cohérence des montants (TTC, TVA 5.5%)
${specificRules[typeCEE] || ""}

Réponds STRICTEMENT en JSON valide, sans markdown, sans texte autour :

{
  "score": <entier 0-100>,
  "erreurs_critiques": [<string>, ...],
  "anomalies": [<string>, ...],
  "elements_conformes": [<string>, ...],
  "risque_rejet": "<Faible|Modéré|Élevé|Critique>",
  "resume": "<2-3 phrases professionnelles>"
}

SCORING : partir de 100, -20 par erreur critique, -8 par anomalie, -3 par élément mineur.
risque_rejet : Critique si score<40, Élevé si <60, Modéré si <75, Faible si >=75`;
}

async function analyzeWithClaude(pdfText, filename) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY manquante dans .env");

  const typeCEE = detectTypeCEE(pdfText);

  const response = await fetch(ANTHROPIC_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-opus-4-5",
      max_tokens: 1024,
      system: buildSystemPrompt(typeCEE),
      messages: [{
        role: "user",
        content: `Analyse ce dossier CEE (fichier : "${filename}") :\n\n---\n${pdfText.slice(0, 45000)}\n---\n\nRetourne uniquement le JSON.`,
      }],
    }),
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    if (response.status === 401) throw new Error("Clé API Anthropic invalide.");
    if (response.status === 529) throw new Error("API surchargée. Réessayez.");
    throw new Error(err?.error?.message || `Erreur API ${response.status}`);
  }

  const data = await response.json();
  const raw = data.content.filter(b => b.type === "text").map(b => b.text).join("");
  const result = parseResponse(raw);
  return { ...result, typeCEE };
}

function parseResponse(raw) {
  try { return validate(JSON.parse(raw.trim())); } catch {}

  const fence = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) { try { return validate(JSON.parse(fence[1].trim())); } catch {} }

  const start = raw.indexOf("{");
  if (start !== -1) {
    let depth = 0;
    for (let i = start; i < raw.length; i++) {
      if (raw[i] === "{") depth++;
      else if (raw[i] === "}") {
        depth--;
        if (depth === 0) {
          try { return validate(JSON.parse(raw.slice(start, i + 1))); } catch {}
        }
      }
    }
  }
  throw new Error("Impossible de parser la réponse IA.");
}

function validate(p) {
  return {
    score:              Math.min(100, Math.max(0, Number(p.score) || 0)),
    erreurs_critiques:  Array.isArray(p.erreurs_critiques)  ? p.erreurs_critiques  : [],
    anomalies:          Array.isArray(p.anomalies)          ? p.anomalies          : [],
    elements_conformes: Array.isArray(p.elements_conformes) ? p.elements_conformes : [],
    risque_rejet:       p.risque_rejet || "Indéfini",
    resume:             p.resume       || "Analyse terminée.",
  };
}

module.exports = { analyzeWithClaude, detectTypeCEE };