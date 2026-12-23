import { GoogleGenAI } from '@google/genai';
import type { DocumentChunk, ExtractedPage } from './rag.js';
import { verifyQuoteInPages } from './rag.js';

const MODEL = 'gemini-helium';

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    const err = new Error(
      'GEMINI_API_KEY is not configured on the server. Please add your Gemini API key in Settings > Secrets.',
    );
    (err as Error & { statusCode?: number }).statusCode = 503;
    throw err;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function safeParseJson<T>(raw: string | undefined, fallbackMsg: string): T {
  if (!raw || !raw.trim()) {
    throw new Error(`${fallbackMsg}: Empty response from Gemini.`);
  }
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned) as T;
}

function buildCompactDocumentContext(pages: ExtractedPage[], maxChars = 65000): string {
  const parts: string[] = [];
  let used = 0;
  for (const p of pages) {
    const header = `\n--- PAGE ${p.pageNumber} ---\n`;
    const body = p.text || '[No readable text on this page]';
    const remaining = maxChars - used - header.length;
    if (remaining <= 100) {
      parts.push(`\n[Note: Document truncated after Page ${p.pageNumber - 1} due to context limit.]`);
      break;
    }
    const slice = body.length > remaining ? `${body.slice(0, remaining)}\n[Truncated]` : body;
    parts.push(header + slice);
    used += header.length + slice.length;
  }
  return parts.join('\n');
}

export async function runGeminiOcr(
  base64Data: string,
  mimeType: string,
): Promise<ExtractedPage[]> {
  const ai = getAiClient();
  const isPdf = mimeType === 'application/pdf';
  const block = isPdf
    ? { type: 'document' as const, mime_type: 'application/pdf', data: base64Data }
    : { type: 'image' as const, mime_type: mimeType, data: base64Data };

  const interaction = await ai.interactions.create({
    model: MODEL,
    input: [
      block,
      {
        type: 'text',
        text: 'Transcribe ALL readable text from this scanned legal document accurately, preserving paragraph breaks, headings, clause numbers, dates, and monetary figures. Separate pages clearly in the pages array. Do not summarize, invent, or alter any text. If a section is illegible, mark it as [illegible].',
      },
    ],
    system_instruction:
      'You are an accurate legal OCR transcription engine. Output strictly valid JSON matching the requested schema.',
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          pages: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                pageNumber: { type: 'integer' },
                text: { type: 'string' },
              },
              required: ['pageNumber', 'text'],
            },
          },
        },
        required: ['pages'],
      },
    },
    store: false,
  });

  const parsed = safeParseJson<{ pages: ExtractedPage[] }>(
    interaction.output_text,
    'OCR extraction failed',
  );
  return (parsed.pages || []).filter((p) => typeof p.text === 'string' && p.text.trim().length > 0);
}

export interface VerificationResult {
  status: 'GREEN' | 'YELLOW' | 'RED';
  appearsToBeLegalDocument: boolean;
  documentType: string;
  agreementTitle: string;
  parties: string[];
  importantDates: string[];
  readableContentAvailable: boolean;
  missingOrIncompleteInfo: string[];
  insufficientEvidence: boolean;
  reason: string;
  disclaimer: string;
}

export async function verifyLegalDocument(
  fileName: string,
  pages: ExtractedPage[],
): Promise<VerificationResult> {
  const ai = getAiClient();
  const docContext = buildCompactDocumentContext(pages, 30000);

  const interaction = await ai.interactions.create({
    model: MODEL,
    input: `Uploaded file name: ${fileName}\nTotal extracted pages: ${pages.length}\n\nDocument content:\n${docContext}`,
    system_instruction: `You are LegalEase AI's document verification classifier.
Determine whether the uploaded document appears to be a legal agreement, contract, lease, NDA, employment offer, terms of service, deed, or formal legal notice.
Status definitions:
- GREEN: Appears to be a legal agreement with readable text and sufficient structure for analysis.
- YELLOW: Possibly a legal document or partial contract, or missing key sections/clarity — additional verification is needed.
- RED: Does not appear to be a legal agreement (e.g., recipe, invoice only, essay, random image, gibberish) OR cannot be reliably read/processed.

CRITICAL RULES:
- Never claim that an agreement is legally valid, authentic, enforceable, or officially certified.
- Use careful wording like "appears to be", "possibly", "insufficient evidence to confirm".
- Extract only facts directly present in the text. Never invent parties, titles, or dates.
- If text is too short or unreadable, set readableContentAvailable to false and insufficientEvidence to true.`,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          status: { type: 'string', enum: ['GREEN', 'YELLOW', 'RED'] },
          appearsToBeLegalDocument: { type: 'boolean' },
          documentType: { type: 'string' },
          agreementTitle: { type: 'string' },
          parties: { type: 'array', items: { type: 'string' } },
          importantDates: { type: 'array', items: { type: 'string' } },
          readableContentAvailable: { type: 'boolean' },
          missingOrIncompleteInfo: { type: 'array', items: { type: 'string' } },
          insufficientEvidence: { type: 'boolean' },
          reason: { type: 'string' },
        },
        required: [
          'status',
          'appearsToBeLegalDocument',
          'documentType',
          'agreementTitle',
          'parties',
          'importantDates',
          'readableContentAvailable',
          'missingOrIncompleteInfo',
          'insufficientEvidence',
          'reason',
        ],
      },
    },
    store: false,
  });

  const result = safeParseJson<Omit<VerificationResult, 'disclaimer'>>(
    interaction.output_text,
    'Document verification failed',
  );
  return {
    ...result,
    disclaimer:
      'Automated classification only indicates whether the text resembles a legal agreement. It does not certify that the document is legally valid, authentic, enforceable, or complete.',
  };
}

export interface ClauseItem {
  id: string;
  title: string;
  category: string;
  originalText: string;
  simpleExplanation: string;
  pageNumber: number | null;
  sectionReference: string;
  potentialConcerns: string;
  supportingReference: string;
  quoteVerified: boolean;
}

export interface ImportantDateItem {
  title: string;
  date: string;
  category: 'start' | 'end' | 'renewal' | 'payment' | 'notice' | 'custom';
  description: string;
  sourceRef: string;
}

export interface BlindSpotItem {
  title: string;
  classification: 'genuinely_missing' | 'not_extractable' | 'worth_considering';
  explanation: string;
  whyItMatters: string;
  documentReference: string;
  suggestedQuestion: string;
}

export interface NegotiationQuestionItem {
  topic: string;
  question: string;
  reason: string;
  clauseReference: string;
}

export interface AnalysisResult {
  overview: string;
  parties: { name: string; role: string; details: string }[];
  importantDates: ImportantDateItem[];
  sections: {
    rightsAndResponsibilities: string[];
    paymentConditions: string[];
    importantObligations: string[];
    terminationConditions: string[];
    renewalConditions: string[];
    confidentialityClauses: string[];
    penaltyClauses: string[];
    disputeResolution: string[];
    potentiallyRiskyClauses: string[];
    unclearOrIncompleteClauses: string[];
  };
  clauses: ClauseItem[];
  blindSpots: BlindSpotItem[];
  negotiationQuestions: NegotiationQuestionItem[];
  limitations: string;
}

export async function analyzeLegalDocument(
  fileName: string,
  pages: ExtractedPage[],
  extractionMethod: string,
): Promise<AnalysisResult> {
  const ai = getAiClient();
  const docContext = buildCompactDocumentContext(pages, 60000);

  const interaction = await ai.interactions.create({
    model: MODEL,
    input: `Document file: ${fileName} (extraction method: ${extractionMethod}, total pages: ${pages.length})\n\n${docContext}`,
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
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          overview: { type: 'string' },
          parties: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                role: { type: 'string' },
                details: { type: 'string' },
              },
              required: ['name', 'role', 'details'],
            },
          },
          importantDates: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                date: { type: 'string' },
                category: {
                  type: 'string',
                  enum: ['start', 'end', 'renewal', 'payment', 'notice', 'custom'],
                },
                description: { type: 'string' },
                sourceRef: { type: 'string' },
              },
              required: ['title', 'date', 'category', 'description', 'sourceRef'],
            },
          },
          sections: {
            type: 'object',
            properties: {
              rightsAndResponsibilities: { type: 'array', items: { type: 'string' } },
              paymentConditions: { type: 'array', items: { type: 'string' } },
              importantObligations: { type: 'array', items: { type: 'string' } },
              terminationConditions: { type: 'array', items: { type: 'string' } },
              renewalConditions: { type: 'array', items: { type: 'string' } },
              confidentialityClauses: { type: 'array', items: { type: 'string' } },
              penaltyClauses: { type: 'array', items: { type: 'string' } },
              disputeResolution: { type: 'array', items: { type: 'string' } },
              potentiallyRiskyClauses: { type: 'array', items: { type: 'string' } },
              unclearOrIncompleteClauses: { type: 'array', items: { type: 'string' } },
            },
            required: [
              'rightsAndResponsibilities',
              'paymentConditions',
              'importantObligations',
              'terminationConditions',
              'renewalConditions',
              'confidentialityClauses',
              'penaltyClauses',
              'disputeResolution',
              'potentiallyRiskyClauses',
              'unclearOrIncompleteClauses',
            ],
          },
          clauses: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                title: { type: 'string' },
                category: { type: 'string' },
                originalText: { type: 'string' },
                simpleExplanation: { type: 'string' },
                pageNumber: { type: 'integer' },
                sectionReference: { type: 'string' },
                potentialConcerns: { type: 'string' },
                supportingReference: { type: 'string' },
              },
              required: [
                'id',
                'title',
                'category',
                'originalText',
                'simpleExplanation',
                'sectionReference',
                'potentialConcerns',
                'supportingReference',
              ],
            },
          },
          blindSpots: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                title: { type: 'string' },
                classification: {
                  type: 'string',
                  enum: ['genuinely_missing', 'not_extractable', 'worth_considering'],
                },
                explanation: { type: 'string' },
                whyItMatters: { type: 'string' },
                documentReference: { type: 'string' },
                suggestedQuestion: { type: 'string' },
              },
              required: [
                'title',
                'classification',
                'explanation',
                'whyItMatters',
                'documentReference',
                'suggestedQuestion',
              ],
            },
          },
          negotiationQuestions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                topic: { type: 'string' },
                question: { type: 'string' },
                reason: { type: 'string' },
                clauseReference: { type: 'string' },
              },
              required: ['topic', 'question', 'reason', 'clauseReference'],
            },
          },
          limitations: { type: 'string' },
        },
        required: [
          'overview',
          'parties',
          'importantDates',
          'sections',
          'clauses',
          'blindSpots',
          'negotiationQuestions',
          'limitations',
        ],
      },
    },
    store: false,
  });

  const raw = safeParseJson<Omit<AnalysisResult, 'clauses'> & { clauses: Omit<ClauseItem, 'quoteVerified'>[] }>(
    interaction.output_text,
    'Document analysis failed',
  );

  // Verify every extracted clause quote against the actual document text
  const verifiedClauses: ClauseItem[] = (raw.clauses || []).map((c, idx) => {
    const check = verifyQuoteInPages(pages, c.originalText, c.pageNumber);
    return {
      ...c,
      id: c.id || `clause-${idx + 1}`,
      pageNumber: check.matchedPageNumber ?? c.pageNumber ?? null,
      quoteVerified: check.verified,
    };
  });

  return {
    ...raw,
    clauses: verifiedClauses,
  };
}

export async function explainLikeIm15(
  clauseText: string,
  language: 'en' | 'te' | 'hi',
  clauseTitle?: string,
) {
  const ai = getAiClient();
  const langName = language === 'te' ? 'Telugu' : language === 'hi' ? 'Hindi' : 'English';

  const interaction = await ai.interactions.create({
    model: MODEL,
    input: `Clause Title: ${clauseTitle || 'Selected Clause'}\nOriginal Legal Text: "${clauseText}"\nTarget Language: ${langName}`,
    system_instruction: `You are explaining a legal clause in the "Explain Like I'm 15" feature.
Use very simple, friendly, everyday ${langName} suitable for a 15-year-old or first-time contract signer.
For Telugu and Hindi, write naturally in native script (${langName === 'Telugu' ? 'తెలుగు' : langName === 'Hindi' ? 'हिन्दी' : 'English'}).
Keep originalLegalLanguage as the exact original clause text provided.
Be accurate and never exaggerate or promise legal outcomes. Not professional legal advice.`,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          originalLegalLanguage: { type: 'string' },
          simpleMeaning: { type: 'string' },
          realLifeExample: { type: 'string' },
          whatThisMeansForYou: { type: 'string' },
          importantThingsToNotice: { type: 'array', items: { type: 'string' } },
        },
        required: [
          'originalLegalLanguage',
          'simpleMeaning',
          'realLifeExample',
          'whatThisMeansForYou',
          'importantThingsToNotice',
        ],
      },
    },
    store: false,
  });

  return safeParseJson<{
    originalLegalLanguage: string;
    simpleMeaning: string;
    realLifeExample: string;
    whatThisMeansForYou: string;
    importantThingsToNotice: string[];
  }>(interaction.output_text, 'Plain-language explanation failed');
}

export interface CitationItem {
  pageNumber: number | null;
  sectionOrParagraph: string;
  quote: string;
  verified: boolean;
}

export async function runWhatIfSimulator(
  scenario: string,
  chunks: DocumentChunk[],
  pages: ExtractedPage[],
) {
  const ai = getAiClient();
  const evidence = chunks
    .map(
      (c) =>
        `[Page ${c.pageNumber}, ${c.paragraphLabel}]: "${c.text}"`,
    )
    .join('\n\n');

  const interaction = await ai.interactions.create({
    model: MODEL,
    input: `Hypothetical Scenario: ${scenario}\n\nRetrieved Agreement Excerpts:\n${evidence || '[No matching excerpts found.]'}`,
    system_instruction: `You are LegalEase AI's interactive "What If Simulator".
Analyze the hypothetical situation strictly using the retrieved agreement excerpts.
Rules:
1. If the contract does NOT address this situation, set addressedInContract to false and clearly explain what is absent.
2. Distinguish clearly between writtenContractTerms (explicitly stated in the document) and assumptionsOrPracticalNotes (general practical observations not written verbatim).
3. Never present hypothetical interpretations as guaranteed legal outcomes.
4. Every citation quote must be verbatim from the retrieved excerpts, with exact pageNumber and sectionOrParagraph.`,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          addressedInContract: { type: 'boolean' },
          summary: { type: 'string' },
          howConditionsApply: { type: 'string' },
          possibleConsequences: { type: 'array', items: { type: 'string' } },
          writtenContractTerms: { type: 'array', items: { type: 'string' } },
          assumptionsOrPracticalNotes: { type: 'array', items: { type: 'string' } },
          citations: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                pageNumber: { type: 'integer' },
                sectionOrParagraph: { type: 'string' },
                quote: { type: 'string' },
              },
              required: ['pageNumber', 'sectionOrParagraph', 'quote'],
            },
          },
          disclaimer: { type: 'string' },
        },
        required: [
          'addressedInContract',
          'summary',
          'howConditionsApply',
          'possibleConsequences',
          'writtenContractTerms',
          'assumptionsOrPracticalNotes',
          'citations',
          'disclaimer',
        ],
      },
    },
    store: false,
  });

  const parsed = safeParseJson<{
    addressedInContract: boolean;
    summary: string;
    howConditionsApply: string;
    possibleConsequences: string[];
    writtenContractTerms: string[];
    assumptionsOrPracticalNotes: string[];
    citations: Omit<CitationItem, 'verified'>[];
    disclaimer: string;
  }>(interaction.output_text, 'What If simulation failed');

  const verifiedCitations: CitationItem[] = (parsed.citations || []).map((c) => {
    const check = verifyQuoteInPages(pages, c.quote, c.pageNumber);
    return {
      ...c,
      pageNumber: check.matchedPageNumber ?? c.pageNumber ?? null,
      verified: check.verified,
    };
  });

  return {
    ...parsed,
    citations: verifiedCitations,
  };
}

export async function generateNegotiationQuestions(
  pages: ExtractedPage[],
  focusArea?: string,
) {
  const ai = getAiClient();
  const docContext = buildCompactDocumentContext(pages, 40000);

  const interaction = await ai.interactions.create({
    model: MODEL,
    input: `${focusArea ? `Focus specifically on: ${focusArea}\n\n` : ''}Agreement text:\n${docContext}`,
    system_instruction: `You are LegalEase AI's Negotiation Assistant.
Help the user prepare respectful, concrete questions to ask the other party BEFORE signing.
Cover: payment conditions, termination, responsibilities, renewal, penalties, unclear clauses, and points needing clarification.
Do NOT rewrite or modify the original agreement. Reference the relevant clause/page whenever present.`,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          questions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                topic: { type: 'string' },
                question: { type: 'string' },
                reason: { type: 'string' },
                clauseReference: { type: 'string' },
              },
              required: ['topic', 'question', 'reason', 'clauseReference'],
            },
          },
          clarificationPoints: { type: 'array', items: { type: 'string' } },
        },
        required: ['questions', 'clarificationPoints'],
      },
    },
    store: false,
  });

  return safeParseJson<{
    questions: NegotiationQuestionItem[];
    clarificationPoints: string[];
  }>(interaction.output_text, 'Negotiation question generation failed');
}

export async function answerAgreementQuestion(
  question: string,
  chunks: DocumentChunk[],
  history: { role: 'user' | 'assistant'; content: string }[],
  pages: ExtractedPage[],
) {
  const ai = getAiClient();
  const evidence = chunks
    .map(
      (c) => `[Page ${c.pageNumber}, ${c.paragraphLabel}]: "${c.text}"`,
    )
    .join('\n\n');

  const recentHistory = history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
    .join('\n');

  const interaction = await ai.interactions.create({
    model: MODEL,
    input: `${recentHistory ? `Recent Conversation:\n${recentHistory}\n\n` : ''}Retrieved Agreement Excerpts:\n${evidence || '[No matching excerpts found.]'}\n\nUser Question: ${question}`,
    system_instruction: `You are "Ask My Agreement", a strictly grounded legal document Q&A assistant.
Follow these rules without exception:
1. Answer ONLY using the Retrieved Agreement Excerpts below.
2. Attach exact supporting citations (pageNumber, sectionOrParagraph, verbatim quote copied exactly from the excerpt).
3. If the excerpts do NOT contain supporting information for the user's question, set noEvidenceFound to true, return an empty citations array, and set answer to:
   "I couldn't find supporting information for this question in your uploaded agreement."
4. Never fabricate clauses, dates, amounts, or citations. If wording is ambiguous, explicitly note the ambiguity.
5. Keep the explanation simple, clear, and accessible for non-lawyers. Do not present answers as professional legal advice.`,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          answer: { type: 'string' },
          noEvidenceFound: { type: 'boolean' },
          citations: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                pageNumber: { type: 'integer' },
                sectionOrParagraph: { type: 'string' },
                quote: { type: 'string' },
              },
              required: ['pageNumber', 'sectionOrParagraph', 'quote'],
            },
          },
        },
        required: ['answer', 'noEvidenceFound', 'citations'],
      },
    },
    store: false,
  });

  const parsed = safeParseJson<{
    answer: string;
    noEvidenceFound: boolean;
    citations: Omit<CitationItem, 'verified'>[];
  }>(interaction.output_text, 'Chat response failed');

  const verifiedCitations: CitationItem[] = (parsed.citations || []).map((c) => {
    const check = verifyQuoteInPages(pages, c.quote, c.pageNumber);
    return {
      ...c,
      pageNumber: check.matchedPageNumber ?? c.pageNumber ?? null,
      verified: check.verified,
    };
  });

  return {
    answer: parsed.noEvidenceFound
      ? "I couldn't find supporting information for this question in your uploaded agreement."
      : parsed.answer,
    noEvidenceFound: parsed.noEvidenceFound,
    citations: parsed.noEvidenceFound ? [] : verifiedCitations,
  };
}

export async function lookupLegalTerm(term: string) {
  const ai = getAiClient();
  const interaction = await ai.interactions.create({
    model: MODEL,
    input: `Define the legal term or phrase: "${term}"`,
    system_instruction: `Provide an accurate, beginner-friendly legal dictionary entry in JSON with English, Telugu (తెలుగు script), and Hindi (हिन्दी script) explanations. Keep explanations practical and concise.`,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          term: { type: 'string' },
          simpleDefinition: { type: 'string' },
          everydayExample: { type: 'string' },
          teluguExplanation: { type: 'string' },
          hindiExplanation: { type: 'string' },
        },
        required: [
          'term',
          'simpleDefinition',
          'everydayExample',
          'teluguExplanation',
          'hindiExplanation',
        ],
      },
    },
    store: false,
  });

  return safeParseJson<{
    term: string;
    simpleDefinition: string;
    everydayExample: string;
    teluguExplanation: string;
    hindiExplanation: string;
  }>(interaction.output_text, 'Dictionary lookup failed');
}
