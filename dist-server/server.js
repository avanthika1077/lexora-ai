// server.ts
import "dotenv/config";
import express from "express";
import path2 from "path";
import fs2 from "fs";
import multer from "multer";
import { z } from "zod";

// server/auth.ts
import crypto from "crypto";
import fs from "fs";
import path from "path";
var GOOGLE_CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
var cachedCerts = null;
var cachedProjectId = null;
function getFirebaseProjectId() {
  if (cachedProjectId) return cachedProjectId;
  if (process.env.FIREBASE_PROJECT_ID) {
    cachedProjectId = process.env.FIREBASE_PROJECT_ID;
    return cachedProjectId;
  }
  const configPath = path.resolve(process.cwd(), "firebase-applet-config.json");
  if (fs.existsSync(configPath)) {
    const raw = JSON.parse(fs.readFileSync(configPath, "utf-8"));
    if (raw?.projectId) {
      cachedProjectId = String(raw.projectId);
      return cachedProjectId;
    }
  }
  throw new Error("Firebase project ID not found in firebase-applet-config.json or FIREBASE_PROJECT_ID");
}
async function getPublicCerts() {
  const now = Date.now();
  if (cachedCerts && cachedCerts.expiresAt > now) {
    return cachedCerts.certs;
  }
  const res = await fetch(GOOGLE_CERTS_URL);
  if (!res.ok) {
    throw new Error(`Failed to fetch Google public certificates (${res.status})`);
  }
  const certs = await res.json();
  const cacheControl = res.headers.get("cache-control") || "";
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const ttlMs = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) * 1e3 : 3600 * 1e3;
  cachedCerts = { certs, expiresAt: now + ttlMs };
  return certs;
}
function base64UrlDecode(segment) {
  const padded = segment.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - padded.length % 4) % 4;
  return Buffer.from(padded + "=".repeat(padLen), "base64");
}
async function verifyFirebaseIdToken(token) {
  const parts = token.split(".");
  if (parts.length !== 3) {
    throw new Error("Malformed authentication token");
  }
  const [headerB64, payloadB64, signatureB64] = parts;
  const header = JSON.parse(base64UrlDecode(headerB64).toString("utf-8"));
  const payload = JSON.parse(base64UrlDecode(payloadB64).toString("utf-8"));
  if (header.alg !== "RS256" || !header.kid) {
    throw new Error("Invalid token algorithm or key ID");
  }
  const projectId = getFirebaseProjectId();
  const nowSec = Math.floor(Date.now() / 1e3);
  if (payload.aud !== projectId) {
    throw new Error("Token audience mismatch");
  }
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error("Token issuer mismatch");
  }
  if (!payload.sub || typeof payload.sub !== "string" || payload.sub.length > 128) {
    throw new Error("Invalid token subject");
  }
  if (typeof payload.exp !== "number" || payload.exp <= nowSec) {
    throw new Error("Authentication token expired");
  }
  if (typeof payload.iat !== "number" || payload.iat > nowSec + 300) {
    throw new Error("Invalid token issued-at time");
  }
  const certs = await getPublicCerts();
  const certPem = certs[header.kid];
  if (!certPem) {
    throw new Error("Signing certificate not found for token");
  }
  const verifier = crypto.createVerify("RSA-SHA256");
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signatureValid = verifier.verify(certPem, base64UrlDecode(signatureB64));
  if (!signatureValid) {
    throw new Error("Invalid token signature");
  }
  return {
    uid: payload.sub,
    email: payload.email ?? null,
    emailVerified: Boolean(payload.email_verified),
    name: payload.name ?? null
  };
}
async function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  if (!header.startsWith("Bearer ")) {
    res.status(401).json({ error: "Authentication required. Please sign in and retry." });
    return;
  }
  const token = header.slice("Bearer ".length).trim();
  if (!token) {
    res.status(401).json({ error: "Missing authentication token." });
    return;
  }
  try {
    req.authUser = await verifyFirebaseIdToken(token);
    next();
  } catch (err) {
    const message = err instanceof Error ? err.message : "Invalid authentication token";
    res.status(401).json({ error: `Session verification failed: ${message}` });
  }
}

// server/extract.ts
import mammoth from "mammoth";
function splitTextIntoReadablePages(fullText, maxCharsPerPage = 3200) {
  const cleaned = fullText.replace(/\r\n/g, "\n").trim();
  if (!cleaned) return [];
  if (cleaned.includes("\f")) {
    return cleaned.split("\f").map((text, i) => ({ pageNumber: i + 1, text: text.trim() })).filter((p) => p.text.length > 0);
  }
  const paragraphs = cleaned.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const pages = [];
  let buffer = "";
  for (const para of paragraphs) {
    if (buffer.length > 0 && buffer.length + para.length + 2 > maxCharsPerPage) {
      pages.push({ pageNumber: pages.length + 1, text: buffer.trim() });
      buffer = para;
    } else {
      buffer = buffer ? `${buffer}

${para}` : para;
    }
  }
  if (buffer.trim()) {
    pages.push({ pageNumber: pages.length + 1, text: buffer.trim() });
  }
  return pages;
}
async function extractPdfTextPages(buffer) {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const data = new Uint8Array(buffer);
  const loadingTask = pdfjs.getDocument({
    data,
    useSystemFonts: true,
    disableFontFace: true
  });
  const pdfDoc = await loadingTask.promise;
  const pages = [];
  for (let i = 1; i <= Math.min(pdfDoc.numPages, 60); i++) {
    const page = await pdfDoc.getPage(i);
    const textContent = await page.getTextContent();
    let lastY = null;
    let lines = [];
    let currentLine = "";
    for (const item of textContent.items) {
      if (!("str" in item)) continue;
      const y = Array.isArray(item.transform) ? item.transform[5] : null;
      if (lastY !== null && y !== null && Math.abs(y - lastY) > 6) {
        if (currentLine.trim()) lines.push(currentLine.trim());
        if (Math.abs(y - lastY) > 16) lines.push("");
        currentLine = item.str;
      } else {
        currentLine += (currentLine && item.str && !currentLine.endsWith(" ") && !item.str.startsWith(" ") ? " " : "") + item.str;
      }
      if (y !== null) lastY = y;
    }
    if (currentLine.trim()) lines.push(currentLine.trim());
    const pageText = lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
    pages.push({ pageNumber: i, text: pageText });
  }
  await loadingTask.destroy();
  return pages;
}
async function extractDocxPages(buffer) {
  const result = await mammoth.extractRawText({ buffer });
  const pages = splitTextIntoReadablePages(result.value, 3200);
  return {
    pages,
    extractionMethod: "docx",
    pageCount: pages.length,
    notes: "DOCX does not contain fixed print pagination; sections are grouped into logical reading pages."
  };
}
function extractTxtPages(buffer) {
  const text = buffer.toString("utf-8");
  const pages = splitTextIntoReadablePages(text, 3200);
  return {
    pages,
    extractionMethod: "txt",
    pageCount: pages.length,
    notes: "Plain text documents do not contain native page numbers; text is grouped into logical reading pages."
  };
}

// server/gemini.ts
import { GoogleGenAI } from "@google/genai";

// server/rag.ts
var STOP_WORDS = /* @__PURE__ */ new Set([
  "the",
  "a",
  "an",
  "and",
  "or",
  "but",
  "if",
  "then",
  "else",
  "when",
  "at",
  "by",
  "for",
  "with",
  "about",
  "against",
  "between",
  "into",
  "through",
  "during",
  "before",
  "after",
  "above",
  "below",
  "to",
  "from",
  "up",
  "down",
  "in",
  "out",
  "on",
  "off",
  "over",
  "under",
  "again",
  "further",
  "once",
  "here",
  "there",
  "where",
  "why",
  "how",
  "all",
  "any",
  "both",
  "each",
  "few",
  "more",
  "most",
  "other",
  "some",
  "such",
  "no",
  "nor",
  "not",
  "only",
  "own",
  "same",
  "so",
  "than",
  "too",
  "very",
  "can",
  "will",
  "just",
  "should",
  "now",
  "what",
  "which",
  "who",
  "whom",
  "this",
  "that",
  "these",
  "those",
  "am",
  "is",
  "are",
  "was",
  "were",
  "be",
  "been",
  "being",
  "have",
  "has",
  "had",
  "having",
  "do",
  "does",
  "did",
  "doing",
  "shall",
  "may",
  "might",
  "must",
  "would",
  "could",
  "my",
  "your",
  "our",
  "their",
  "me",
  "us"
]);
function tokenize(text) {
  return text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}
function chunkAgreementPages(pages) {
  const chunks = [];
  for (const page of pages) {
    const rawParas = page.text.split(/\n{2,}/).map((p) => p.replace(/\s+/g, " ").trim()).filter((p) => p.length > 0);
    let paraIdx = 0;
    for (const para of rawParas) {
      if (para.length <= 1200) {
        paraIdx += 1;
        chunks.push({
          chunkId: `p${page.pageNumber}-para${paraIdx}`,
          pageNumber: page.pageNumber,
          paragraphLabel: `Paragraph ${paraIdx}`,
          text: para
        });
      } else {
        const sentences = para.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [para];
        let buffer = "";
        for (const s of sentences) {
          if ((buffer + " " + s).trim().length > 900 && buffer.length > 0) {
            paraIdx += 1;
            chunks.push({
              chunkId: `p${page.pageNumber}-para${paraIdx}`,
              pageNumber: page.pageNumber,
              paragraphLabel: `Paragraph ${paraIdx}`,
              text: buffer.trim()
            });
            buffer = s;
          } else {
            buffer = `${buffer} ${s}`.trim();
          }
        }
        if (buffer.trim()) {
          paraIdx += 1;
          chunks.push({
            chunkId: `p${page.pageNumber}-para${paraIdx}`,
            pageNumber: page.pageNumber,
            paragraphLabel: `Paragraph ${paraIdx}`,
            text: buffer.trim()
          });
        }
      }
    }
  }
  return chunks;
}
function retrieveRelevantChunks(pages, query, topK = 8) {
  const chunks = chunkAgreementPages(pages);
  if (chunks.length === 0) return [];
  if (chunks.length <= topK) return chunks;
  const queryTokens = tokenize(query);
  const queryLower = query.toLowerCase();
  const df = /* @__PURE__ */ new Map();
  const chunkTokensList = chunks.map((chunk) => {
    const tokens = tokenize(chunk.text);
    const unique = new Set(tokens);
    for (const t of unique) {
      df.set(t, (df.get(t) || 0) + 1);
    }
    return tokens;
  });
  const avgDl = chunkTokensList.reduce((acc, t) => acc + t.length, 0) / Math.max(1, chunkTokensList.length);
  const N = chunks.length;
  const k1 = 1.4;
  const b = 0.72;
  const clauseMatch = queryLower.match(/(?:clause|section|article|para|paragraph)\s*(\d+(?:\.\d+)?)/i);
  const requestedClause = clauseMatch ? clauseMatch[1] : null;
  const scored = chunks.map((chunk, idx) => {
    const tokens = chunkTokensList[idx];
    const dl = tokens.length || 1;
    const tfMap = /* @__PURE__ */ new Map();
    for (const t of tokens) {
      tfMap.set(t, (tfMap.get(t) || 0) + 1);
    }
    let score = 0;
    for (const qt of queryTokens) {
      const tf = tfMap.get(qt) || 0;
      if (tf === 0) continue;
      const docFreq = df.get(qt) || 1;
      const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
      const num = tf * (k1 + 1);
      const den = tf + k1 * (1 - b + b * (dl / avgDl));
      score += idf * (num / den);
    }
    const lowerText = chunk.text.toLowerCase();
    if (queryLower.length > 6 && lowerText.includes(queryLower)) {
      score += 4;
    }
    if (requestedClause && new RegExp(`(^|\\s|clause\\s+|section\\s+|article\\s+)${requestedClause.replace(".", "\\.")}(\\s|\\.|\\:|\\)|$)`).test(
      lowerText
    )) {
      score += 5;
    }
    if (/late|delay|overdue|miss.*pay/.test(queryLower) && /late|interest|penalty|default|overdue|due date/.test(lowerText)) {
      score += 2.2;
    }
    if (/terminat|cancel|exit|leave|end early/.test(queryLower) && /terminat|cancel|notice|lock-in|lock in|early/.test(lowerText)) {
      score += 2.2;
    }
    if (/renew|extend|expire|expiry|end date/.test(queryLower) && /renew|expire|expiry|term|extension|month|year/.test(lowerText)) {
      score += 2.2;
    }
    if (/pay|rent|fee|deposit|refund|cost/.test(queryLower) && /pay|rent|fee|deposit|refund|amount|rupee|inr|₹|\$/.test(lowerText)) {
      score += 2;
    }
    return { chunk, score };
  });
  scored.sort((a, b2) => b2.score - a.score);
  const top = scored.filter((s) => s.score > 0).slice(0, topK).map((s) => s.chunk);
  if (top.length === 0) {
    return chunks.slice(0, Math.min(topK, chunks.length));
  }
  return top;
}
function verifyQuoteInPages(pages, quote, claimedPageNumber) {
  const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const qNorm = norm(quote);
  if (!qNorm || qNorm.length < 8) {
    return { verified: false, matchedPageNumber: claimedPageNumber ?? null };
  }
  const snippet = qNorm.length > 60 ? qNorm.slice(0, 60) : qNorm;
  if (claimedPageNumber) {
    const claimed = pages.find((p) => p.pageNumber === claimedPageNumber);
    if (claimed && norm(claimed.text).includes(snippet)) {
      return { verified: true, matchedPageNumber: claimedPageNumber };
    }
  }
  for (const p of pages) {
    if (norm(p.text).includes(snippet)) {
      return { verified: true, matchedPageNumber: p.pageNumber };
    }
  }
  return { verified: false, matchedPageNumber: claimedPageNumber ?? null };
}

// server/gemini.ts
var MODEL = "gemini-helium";
function getAiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY") {
    const err = new Error(
      "GEMINI_API_KEY is not configured on the server. Please add your Gemini API key in Settings > Secrets."
    );
    err.statusCode = 503;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } }
  });
}
function safeParseJson(raw, fallbackMsg) {
  if (!raw || !raw.trim()) {
    throw new Error(`${fallbackMsg}: Empty response from Gemini.`);
  }
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  return JSON.parse(cleaned);
}
function buildCompactDocumentContext(pages, maxChars = 65e3) {
  const parts = [];
  let used = 0;
  for (const p of pages) {
    const header = `
--- PAGE ${p.pageNumber} ---
`;
    const body = p.text || "[No readable text on this page]";
    const remaining = maxChars - used - header.length;
    if (remaining <= 100) {
      parts.push(`
[Note: Document truncated after Page ${p.pageNumber - 1} due to context limit.]`);
      break;
    }
    const slice = body.length > remaining ? `${body.slice(0, remaining)}
[Truncated]` : body;
    parts.push(header + slice);
    used += header.length + slice.length;
  }
  return parts.join("\n");
}
async function runGeminiOcr(base64Data, mimeType) {
  const ai = getAiClient();
  const isPdf = mimeType === "application/pdf";
  const block = isPdf ? { type: "document", mime_type: "application/pdf", data: base64Data } : { type: "image", mime_type: mimeType, data: base64Data };
  const interaction = await ai.interactions.create({
    model: MODEL,
    input: [
      block,
      {
        type: "text",
        text: "Transcribe ALL readable text from this scanned legal document accurately, preserving paragraph breaks, headings, clause numbers, dates, and monetary figures. Separate pages clearly in the pages array. Do not summarize, invent, or alter any text. If a section is illegible, mark it as [illegible]."
      }
    ],
    system_instruction: "You are an accurate legal OCR transcription engine. Output strictly valid JSON matching the requested schema.",
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          pages: {
            type: "array",
            items: {
              type: "object",
              properties: {
                pageNumber: { type: "integer" },
                text: { type: "string" }
              },
              required: ["pageNumber", "text"]
            }
          }
        },
        required: ["pages"]
      }
    },
    store: false
  });
  const parsed = safeParseJson(
    interaction.output_text,
    "OCR extraction failed"
  );
  return (parsed.pages || []).filter((p) => typeof p.text === "string" && p.text.trim().length > 0);
}
async function verifyLegalDocument(fileName, pages) {
  const ai = getAiClient();
  const docContext = buildCompactDocumentContext(pages, 3e4);
  const interaction = await ai.interactions.create({
    model: MODEL,
    input: `Uploaded file name: ${fileName}
Total extracted pages: ${pages.length}

Document content:
${docContext}`,
    system_instruction: `You are LegalEase AI's document verification classifier.
Determine whether the uploaded document appears to be a legal agreement, contract, lease, NDA, employment offer, terms of service, deed, or formal legal notice.
Status definitions:
- GREEN: Appears to be a legal agreement with readable text and sufficient structure for analysis.
- YELLOW: Possibly a legal document or partial contract, or missing key sections/clarity \u2014 additional verification is needed.
- RED: Does not appear to be a legal agreement (e.g., recipe, invoice only, essay, random image, gibberish) OR cannot be reliably read/processed.

CRITICAL RULES:
- Never claim that an agreement is legally valid, authentic, enforceable, or officially certified.
- Use careful wording like "appears to be", "possibly", "insufficient evidence to confirm".
- Extract only facts directly present in the text. Never invent parties, titles, or dates.
- If text is too short or unreadable, set readableContentAvailable to false and insufficientEvidence to true.`,
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          status: { type: "string", enum: ["GREEN", "YELLOW", "RED"] },
          appearsToBeLegalDocument: { type: "boolean" },
          documentType: { type: "string" },
          agreementTitle: { type: "string" },
          parties: { type: "array", items: { type: "string" } },
          importantDates: { type: "array", items: { type: "string" } },
          readableContentAvailable: { type: "boolean" },
          missingOrIncompleteInfo: { type: "array", items: { type: "string" } },
          insufficientEvidence: { type: "boolean" },
          reason: { type: "string" }
        },
        required: [
          "status",
          "appearsToBeLegalDocument",
          "documentType",
          "agreementTitle",
          "parties",
          "importantDates",
          "readableContentAvailable",
          "missingOrIncompleteInfo",
          "insufficientEvidence",
          "reason"
        ]
      }
    },
    store: false
  });
  const result = safeParseJson(
    interaction.output_text,
    "Document verification failed"
  );
  return {
    ...result,
    disclaimer: "Automated classification only indicates whether the text resembles a legal agreement. It does not certify that the document is legally valid, authentic, enforceable, or complete."
  };
}
async function analyzeLegalDocument(fileName, pages, extractionMethod) {
  const ai = getAiClient();
  const docContext = buildCompactDocumentContext(pages, 6e4);
  const interaction = await ai.interactions.create({
    model: MODEL,
    input: `Document file: ${fileName} (extraction method: ${extractionMethod}, total pages: ${pages.length})

${docContext}`,
    system_instruction: `You are LegalEase AI, a careful plain-language legal document analysis assistant for non-technical users.
Analyze ONLY the text provided. Do NOT invent clauses, dates, section headings, or page numbers.

Rules:
1. For EVERY clause extracted, include:
   - Exact verbatim excerpt in originalText (short, direct quote from the text so it can be highlighted).
   - Clear plain-English simpleExplanation.
   - pageNumber matching the exact "--- PAGE X ---" header (or null if uncertain).
   - sectionReference (exact heading/clause number from text, or "Exact section label unavailable").
   - potentialConcerns (practical things a signer should notice; state "None clearly identified" if benign).
   - supportingReference (e.g., "Page 2, Section 4.1").
2. Organize clear bullet takeaways across all 10 section arrays: rightsAndResponsibilities, paymentConditions, importantObligations, terminationConditions, renewalConditions, confidentialityClauses, penaltyClauses, disputeResolution, potentiallyRiskyClauses, unclearOrIncompleteClauses. If a category is not mentioned in the agreement, return an array containing a single honest note like "Not mentioned in the uploaded agreement."
3. Extract importantDates in YYYY-MM-DD format when an exact calendar date is written, or the exact phrasing (e.g., "Within 5th of every month" / "30 days prior notice") if relative. Categorize strictly as start, end, renewal, payment, notice, or custom.
4. For blindSpots, check a thorough contract checklist and clearly classify each finding as:
   - genuinely_missing: Clearly absent from the uploaded text.
   - not_extractable: Possibly obscured, truncated, or unclear in extracted text.
   - worth_considering: Optional protections commonly discussed before signing (NOT a legal violation!).
5. For negotiationQuestions, produce practical, polite questions a user can ask the other party before signing. Do NOT rewrite the contract.
6. Write limitations clearly (e.g., automated analysis is informational, not professional legal advice, and notes if page numbering is logical for TXT/DOCX).`,
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          overview: { type: "string" },
          parties: {
            type: "array",
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                role: { type: "string" },
                details: { type: "string" }
              },
              required: ["name", "role", "details"]
            }
          },
          importantDates: {
            type: "array",
            items: {
              type: "object",
              properties: {
                title: { type: "string" },
                date: { type: "string" },
                category: {
                  type: "string",
                  enum: ["start", "end", "renewal", "payment", "notice", "custom"]
                },
                description: { type: "string" },
                sourceRef: { type: "string" }
              },
              required: ["title", "date", "category", "description", "sourceRef"]
            }
          },
          sections: {
            type: "object",
            properties: {
              rightsAndResponsibilities: { type: "array", items: { type: "string" } },
              paymentConditions: { type: "array", items: { type: "string" } },
              importantObligations: { type: "array", items: { type: "string" } },
              terminationConditions: { type: "array", items: { type: "string" } },
              renewalConditions: { type: "array", items: { type: "string" } },
              confidentialityClauses: { type: "array", items: { type: "string" } },
              penaltyClauses: { type: "array", items: { type: "string" } },
              disputeResolution: { type: "array", items: { type: "string" } },
              potentiallyRiskyClauses: { type: "array", items: { type: "string" } },
              unclearOrIncompleteClauses: { type: "array", items: { type: "string" } }
            },
            required: [
              "rightsAndResponsibilities",
              "paymentConditions",
              "importantObligations",
              "terminationConditions",
              "renewalConditions",
              "confidentialityClauses",
              "penaltyClauses",
              "disputeResolution",
              "potentiallyRiskyClauses",
              "unclearOrIncompleteClauses"
            ]
          },
          clauses: {
            type: "array",
            items: {
              type: "object",
              properties: {
                id: { type: "string" },
                title: { type: "string" },
                category: { type: "string" },
                originalText: { type: "string" },
                simpleExplanation: { type: "string" },
                pageNumber: { type: "integer" },
                sectionReference: { type: "string" },
                potentialConcerns: { type: "string" },
                supportingReference: { type: "string" }
              },
              required: [
                "id",
                "title",
                "category",
                "originalText",
                "simpleExplanation",
                "sectionReference",
                "potentialConcerns",
                "supportingReference"
              ]
            }
          },
          blindSpots: {
            type: "array",
            items: {
              type: "object",
              properties: {
                title: { type: "string" },
                classification: {
                  type: "string",
                  enum: ["genuinely_missing", "not_extractable", "worth_considering"]
                },
                explanation: { type: "string" },
                whyItMatters: { type: "string" },
                documentReference: { type: "string" },
                suggestedQuestion: { type: "string" }
              },
              required: [
                "title",
                "classification",
                "explanation",
                "whyItMatters",
                "documentReference",
                "suggestedQuestion"
              ]
            }
          },
          negotiationQuestions: {
            type: "array",
            items: {
              type: "object",
              properties: {
                topic: { type: "string" },
                question: { type: "string" },
                reason: { type: "string" },
                clauseReference: { type: "string" }
              },
              required: ["topic", "question", "reason", "clauseReference"]
            }
          },
          limitations: { type: "string" }
        },
        required: [
          "overview",
          "parties",
          "importantDates",
          "sections",
          "clauses",
          "blindSpots",
          "negotiationQuestions",
          "limitations"
        ]
      }
    },
    store: false
  });
  const raw = safeParseJson(
    interaction.output_text,
    "Document analysis failed"
  );
  const verifiedClauses = (raw.clauses || []).map((c, idx) => {
    const check = verifyQuoteInPages(pages, c.originalText, c.pageNumber);
    return {
      ...c,
      id: c.id || `clause-${idx + 1}`,
      pageNumber: check.matchedPageNumber ?? c.pageNumber ?? null,
      quoteVerified: check.verified
    };
  });
  return {
    ...raw,
    clauses: verifiedClauses
  };
}
async function explainLikeIm15(clauseText, language, clauseTitle) {
  const ai = getAiClient();
  const langName = language === "te" ? "Telugu" : language === "hi" ? "Hindi" : "English";
  const interaction = await ai.interactions.create({
    model: MODEL,
    input: `Clause Title: ${clauseTitle || "Selected Clause"}
Original Legal Text: "${clauseText}"
Target Language: ${langName}`,
    system_instruction: `You are explaining a legal clause in the "Explain Like I'm 15" feature.
Use very simple, friendly, everyday ${langName} suitable for a 15-year-old or first-time contract signer.
For Telugu and Hindi, write naturally in native script (${langName === "Telugu" ? "\u0C24\u0C46\u0C32\u0C41\u0C17\u0C41" : langName === "Hindi" ? "\u0939\u093F\u0928\u094D\u0926\u0940" : "English"}).
Keep originalLegalLanguage as the exact original clause text provided.
Be accurate and never exaggerate or promise legal outcomes. Not professional legal advice.`,
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          originalLegalLanguage: { type: "string" },
          simpleMeaning: { type: "string" },
          realLifeExample: { type: "string" },
          whatThisMeansForYou: { type: "string" },
          importantThingsToNotice: { type: "array", items: { type: "string" } }
        },
        required: [
          "originalLegalLanguage",
          "simpleMeaning",
          "realLifeExample",
          "whatThisMeansForYou",
          "importantThingsToNotice"
        ]
      }
    },
    store: false
  });
  return safeParseJson(interaction.output_text, "Plain-language explanation failed");
}
async function runWhatIfSimulator(scenario, chunks, pages) {
  const ai = getAiClient();
  const evidence = chunks.map(
    (c) => `[Page ${c.pageNumber}, ${c.paragraphLabel}]: "${c.text}"`
  ).join("\n\n");
  const interaction = await ai.interactions.create({
    model: MODEL,
    input: `Hypothetical Scenario: ${scenario}

Retrieved Agreement Excerpts:
${evidence || "[No matching excerpts found.]"}`,
    system_instruction: `You are LegalEase AI's interactive "What If Simulator".
Analyze the hypothetical situation strictly using the retrieved agreement excerpts.
Rules:
1. If the contract does NOT address this situation, set addressedInContract to false and clearly explain what is absent.
2. Distinguish clearly between writtenContractTerms (explicitly stated in the document) and assumptionsOrPracticalNotes (general practical observations not written verbatim).
3. Never present hypothetical interpretations as guaranteed legal outcomes.
4. Every citation quote must be verbatim from the retrieved excerpts, with exact pageNumber and sectionOrParagraph.`,
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          addressedInContract: { type: "boolean" },
          summary: { type: "string" },
          howConditionsApply: { type: "string" },
          possibleConsequences: { type: "array", items: { type: "string" } },
          writtenContractTerms: { type: "array", items: { type: "string" } },
          assumptionsOrPracticalNotes: { type: "array", items: { type: "string" } },
          citations: {
            type: "array",
            items: {
              type: "object",
              properties: {
                pageNumber: { type: "integer" },
                sectionOrParagraph: { type: "string" },
                quote: { type: "string" }
              },
              required: ["pageNumber", "sectionOrParagraph", "quote"]
            }
          },
          disclaimer: { type: "string" }
        },
        required: [
          "addressedInContract",
          "summary",
          "howConditionsApply",
          "possibleConsequences",
          "writtenContractTerms",
          "assumptionsOrPracticalNotes",
          "citations",
          "disclaimer"
        ]
      }
    },
    store: false
  });
  const parsed = safeParseJson(interaction.output_text, "What If simulation failed");
  const verifiedCitations = (parsed.citations || []).map((c) => {
    const check = verifyQuoteInPages(pages, c.quote, c.pageNumber);
    return {
      ...c,
      pageNumber: check.matchedPageNumber ?? c.pageNumber ?? null,
      verified: check.verified
    };
  });
  return {
    ...parsed,
    citations: verifiedCitations
  };
}
async function generateNegotiationQuestions(pages, focusArea) {
  const ai = getAiClient();
  const docContext = buildCompactDocumentContext(pages, 4e4);
  const interaction = await ai.interactions.create({
    model: MODEL,
    input: `${focusArea ? `Focus specifically on: ${focusArea}

` : ""}Agreement text:
${docContext}`,
    system_instruction: `You are LegalEase AI's Negotiation Assistant.
Help the user prepare respectful, concrete questions to ask the other party BEFORE signing.
Cover: payment conditions, termination, responsibilities, renewal, penalties, unclear clauses, and points needing clarification.
Do NOT rewrite or modify the original agreement. Reference the relevant clause/page whenever present.`,
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          questions: {
            type: "array",
            items: {
              type: "object",
              properties: {
                topic: { type: "string" },
                question: { type: "string" },
                reason: { type: "string" },
                clauseReference: { type: "string" }
              },
              required: ["topic", "question", "reason", "clauseReference"]
            }
          },
          clarificationPoints: { type: "array", items: { type: "string" } }
        },
        required: ["questions", "clarificationPoints"]
      }
    },
    store: false
  });
  return safeParseJson(interaction.output_text, "Negotiation question generation failed");
}
async function answerAgreementQuestion(question, chunks, history, pages) {
  const ai = getAiClient();
  const evidence = chunks.map(
    (c) => `[Page ${c.pageNumber}, ${c.paragraphLabel}]: "${c.text}"`
  ).join("\n\n");
  const recentHistory = history.slice(-6).map((m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.content}`).join("\n");
  const interaction = await ai.interactions.create({
    model: MODEL,
    input: `${recentHistory ? `Recent Conversation:
${recentHistory}

` : ""}Retrieved Agreement Excerpts:
${evidence || "[No matching excerpts found.]"}

User Question: ${question}`,
    system_instruction: `You are "Ask My Agreement", a strictly grounded legal document Q&A assistant.
Follow these rules without exception:
1. Answer ONLY using the Retrieved Agreement Excerpts below.
2. Attach exact supporting citations (pageNumber, sectionOrParagraph, verbatim quote copied exactly from the excerpt).
3. If the excerpts do NOT contain supporting information for the user's question, set noEvidenceFound to true, return an empty citations array, and set answer to:
   "I couldn't find supporting information for this question in your uploaded agreement."
4. Never fabricate clauses, dates, amounts, or citations. If wording is ambiguous, explicitly note the ambiguity.
5. Keep the explanation simple, clear, and accessible for non-lawyers. Do not present answers as professional legal advice.`,
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          answer: { type: "string" },
          noEvidenceFound: { type: "boolean" },
          citations: {
            type: "array",
            items: {
              type: "object",
              properties: {
                pageNumber: { type: "integer" },
                sectionOrParagraph: { type: "string" },
                quote: { type: "string" }
              },
              required: ["pageNumber", "sectionOrParagraph", "quote"]
            }
          }
        },
        required: ["answer", "noEvidenceFound", "citations"]
      }
    },
    store: false
  });
  const parsed = safeParseJson(interaction.output_text, "Chat response failed");
  const verifiedCitations = (parsed.citations || []).map((c) => {
    const check = verifyQuoteInPages(pages, c.quote, c.pageNumber);
    return {
      ...c,
      pageNumber: check.matchedPageNumber ?? c.pageNumber ?? null,
      verified: check.verified
    };
  });
  return {
    answer: parsed.noEvidenceFound ? "I couldn't find supporting information for this question in your uploaded agreement." : parsed.answer,
    noEvidenceFound: parsed.noEvidenceFound,
    citations: parsed.noEvidenceFound ? [] : verifiedCitations
  };
}
async function lookupLegalTerm(term) {
  const ai = getAiClient();
  const interaction = await ai.interactions.create({
    model: MODEL,
    input: `Define the legal term or phrase: "${term}"`,
    system_instruction: `Provide an accurate, beginner-friendly legal dictionary entry in JSON with English, Telugu (\u0C24\u0C46\u0C32\u0C41\u0C17\u0C41 script), and Hindi (\u0939\u093F\u0928\u094D\u0926\u0940 script) explanations. Keep explanations practical and concise.`,
    response_format: {
      type: "text",
      mime_type: "application/json",
      schema: {
        type: "object",
        properties: {
          term: { type: "string" },
          simpleDefinition: { type: "string" },
          everydayExample: { type: "string" },
          teluguExplanation: { type: "string" },
          hindiExplanation: { type: "string" }
        },
        required: [
          "term",
          "simpleDefinition",
          "everydayExample",
          "teluguExplanation",
          "hindiExplanation"
        ]
      }
    },
    store: false
  });
  return safeParseJson(interaction.output_text, "Dictionary lookup failed");
}

// server.ts
var app = express();
var PORT = Number(process.env.PORT) || 3e3;
app.set("trust proxy", 1);
app.use(express.json({ limit: "10mb" }));
app.use((_req, res, next) => {
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
  next();
});
var ALLOWED_EXTENSIONS = /* @__PURE__ */ new Set([".pdf", ".docx", ".txt", ".jpg", ".jpeg", ".png"]);
var ALLOWED_MIMES = /* @__PURE__ */ new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "text/plain",
  "image/jpeg",
  "image/png",
  "application/octet-stream"
  // fallback when browser omits mime for valid extension
]);
var upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    const ext = path2.extname(file.originalname || "").toLowerCase();
    if (!ALLOWED_EXTENSIONS.has(ext) || !ALLOWED_MIMES.has(file.mimetype)) {
      cb(new Error("Unsupported file type. Upload PDF, DOCX, TXT, JPG, or PNG files only."));
      return;
    }
    cb(null, true);
  }
});
var PageSchema = z.object({
  pageNumber: z.number().int().min(1).max(500),
  text: z.string().max(15e4)
});
var PagesArraySchema = z.array(PageSchema).min(1).max(200);
function handleApiError(res, err, fallback) {
  const errorObj = err;
  const rawMsg = errorObj?.message || fallback;
  let statusCode = errorObj?.statusCode || errorObj?.status || 500;
  let message = rawMsg;
  if (/API_KEY_INVALID|PERMISSION_DENIED/i.test(rawMsg)) {
    statusCode = 502;
    message = "Gemini API rejected the configured key. Please verify GEMINI_API_KEY in Settings > Secrets.";
  } else if (/RESOURCE_EXHAUSTED|429/i.test(rawMsg)) {
    statusCode = 429;
    message = "Gemini API quota or rate limit reached. Please wait briefly and try again.";
  } else if (/SyntaxError|JSON/i.test(rawMsg) && statusCode === 500) {
    statusCode = 502;
    message = `${fallback}. The AI response could not be parsed cleanly\u2014please retry.`;
  }
  console.error(`[API Error] ${fallback}:`, rawMsg);
  res.status(statusCode >= 400 && statusCode < 600 ? statusCode : 500).json({ error: message });
}
app.get("/api/health", (_req, res) => {
  const key = process.env.GEMINI_API_KEY;
  res.json({
    ok: true,
    geminiConfigured: Boolean(key && key !== "MY_GEMINI_API_KEY"),
    smsOtpConfigured: false,
    emailReminderDeliveryConfigured: false
  });
});
app.post("/api/documents/extract", requireAuth, (req, res) => {
  upload.single("file")(req, res, async (uploadErr) => {
    if (uploadErr) {
      res.status(400).json({ error: uploadErr.message || "File upload failed." });
      return;
    }
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: "No file received. Please select a document to upload." });
      return;
    }
    try {
      const ext = path2.extname(file.originalname || "").toLowerCase();
      let pages = [];
      let extractionMethod = "txt";
      let notes;
      if (ext === ".txt") {
        const result = extractTxtPages(file.buffer);
        pages = result.pages;
        extractionMethod = result.extractionMethod;
        notes = result.notes;
      } else if (ext === ".docx") {
        const result = await extractDocxPages(file.buffer);
        pages = result.pages;
        extractionMethod = result.extractionMethod;
        notes = result.notes;
      } else if (ext === ".jpg" || ext === ".jpeg" || ext === ".png") {
        const mimeType = ext === ".png" ? "image/png" : "image/jpeg";
        pages = await runGeminiOcr(file.buffer.toString("base64"), mimeType);
        extractionMethod = "gemini-ocr";
        notes = "Text extracted from image using Gemini multimodal OCR. Please double-check fine print or stamps.";
      } else if (ext === ".pdf") {
        let textPages = [];
        try {
          textPages = await extractPdfTextPages(file.buffer);
        } catch (pdfErr) {
          console.warn("pdfjs text extraction failed, falling back to Gemini OCR:", pdfErr);
        }
        const totalChars = textPages.reduce((sum, p) => sum + p.text.trim().length, 0);
        const avgChars = textPages.length > 0 ? totalChars / textPages.length : 0;
        if (totalChars >= 60 && avgChars >= 45) {
          pages = textPages.filter((p) => p.text.trim().length > 0);
          extractionMethod = "pdf-text";
        } else {
          pages = await runGeminiOcr(file.buffer.toString("base64"), "application/pdf");
          extractionMethod = "gemini-ocr";
          notes = "This PDF appeared to be scanned or image-based, so text was extracted using Gemini OCR.";
        }
      }
      if (!pages || pages.length === 0) {
        res.status(422).json({
          error: "No readable text could be extracted from this file. Please upload a clearer scan, PDF, DOCX, or TXT file."
        });
        return;
      }
      res.json({
        fileName: path2.basename(file.originalname).slice(0, 260),
        fileType: file.mimetype || ext.replace(".", ""),
        fileSize: file.size,
        pageCount: pages.length,
        extractionMethod,
        notes: notes || null,
        pages
      });
    } catch (err) {
      handleApiError(res, err, "Failed to extract document text");
    }
  });
});
app.post("/api/documents/verify", requireAuth, async (req, res) => {
  const schema = z.object({
    fileName: z.string().min(1).max(260),
    pages: PagesArraySchema
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid verification payload." });
    return;
  }
  try {
    const result = await verifyLegalDocument(parsed.data.fileName, parsed.data.pages);
    res.json(result);
  } catch (err) {
    handleApiError(res, err, "Document verification failed");
  }
});
app.post("/api/documents/analyze", requireAuth, async (req, res) => {
  const schema = z.object({
    fileName: z.string().min(1).max(260),
    extractionMethod: z.string().min(1).max(40),
    pages: PagesArraySchema
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid analysis payload." });
    return;
  }
  try {
    const result = await analyzeLegalDocument(
      parsed.data.fileName,
      parsed.data.pages,
      parsed.data.extractionMethod
    );
    res.json(result);
  } catch (err) {
    handleApiError(res, err, "Legal document analysis failed");
  }
});
app.post("/api/documents/eli15", requireAuth, async (req, res) => {
  const schema = z.object({
    clauseText: z.string().min(5).max(8e3),
    clauseTitle: z.string().max(240).optional(),
    language: z.enum(["en", "te", "hi"]).default("en")
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Please provide a valid clause text to simplify." });
    return;
  }
  try {
    const result = await explainLikeIm15(
      parsed.data.clauseText,
      parsed.data.language,
      parsed.data.clauseTitle
    );
    res.json(result);
  } catch (err) {
    handleApiError(res, err, "Explain Like I\u2019m 15 failed");
  }
});
app.post("/api/documents/simulate", requireAuth, async (req, res) => {
  const schema = z.object({
    scenario: z.string().min(5).max(1500),
    pages: PagesArraySchema
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Please describe your hypothetical situation (at least 5 characters)." });
    return;
  }
  try {
    const relevantChunks = retrieveRelevantChunks(parsed.data.pages, parsed.data.scenario, 8);
    const result = await runWhatIfSimulator(
      parsed.data.scenario,
      relevantChunks,
      parsed.data.pages
    );
    res.json(result);
  } catch (err) {
    handleApiError(res, err, "What If simulation failed");
  }
});
app.post("/api/documents/negotiate", requireAuth, async (req, res) => {
  const schema = z.object({
    focusArea: z.string().max(300).optional(),
    pages: PagesArraySchema
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid negotiation request." });
    return;
  }
  try {
    const result = await generateNegotiationQuestions(parsed.data.pages, parsed.data.focusArea);
    res.json(result);
  } catch (err) {
    handleApiError(res, err, "Negotiation assistant failed");
  }
});
app.post("/api/documents/chat", requireAuth, async (req, res) => {
  const schema = z.object({
    question: z.string().min(2).max(2e3),
    pages: PagesArraySchema,
    history: z.array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(8e3)
      })
    ).max(20).default([])
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Please enter a valid question." });
    return;
  }
  try {
    const relevantChunks = retrieveRelevantChunks(parsed.data.pages, parsed.data.question, 8);
    const result = await answerAgreementQuestion(
      parsed.data.question,
      relevantChunks,
      parsed.data.history,
      parsed.data.pages
    );
    res.json(result);
  } catch (err) {
    handleApiError(res, err, "Ask My Agreement request failed");
  }
});
app.post("/api/dictionary/lookup", requireAuth, async (req, res) => {
  const schema = z.object({
    term: z.string().min(2).max(160)
  });
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Please enter a legal term to look up." });
    return;
  }
  try {
    const result = await lookupLegalTerm(parsed.data.term.trim());
    res.json(result);
  } catch (err) {
    handleApiError(res, err, "Dictionary lookup failed");
  }
});
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "API endpoint not found" });
});
async function startServer() {
  const isProd = process.env.NODE_ENV === "production";
  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path2.resolve(process.cwd(), "dist");
    app.use(express.static(distDir));
    app.get("*", (_req, res) => {
      const indexFile = path2.join(distDir, "index.html");
      if (fs2.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send("Build output not found. Run npm run build.");
      }
    });
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`LegalEase AI server running on http://localhost:${PORT}`);
  });
}
startServer().catch((err) => {
  console.error("Fatal server startup error:", err);
  process.exit(1);
});
