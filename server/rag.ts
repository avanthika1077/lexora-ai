export interface ExtractedPage {
  pageNumber: number;
  text: string;
}

export interface DocumentChunk {
  chunkId: string;
  pageNumber: number;
  paragraphLabel: string;
  text: string;
}

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'but', 'if', 'then', 'else', 'when', 'at', 'by', 'for', 'with',
  'about', 'against', 'between', 'into', 'through', 'during', 'before', 'after', 'above', 'below',
  'to', 'from', 'up', 'down', 'in', 'out', 'on', 'off', 'over', 'under', 'again', 'further', 'once',
  'here', 'there', 'where', 'why', 'how', 'all', 'any', 'both', 'each', 'few', 'more', 'most', 'other',
  'some', 'such', 'no', 'nor', 'not', 'only', 'own', 'same', 'so', 'than', 'too', 'very', 'can', 'will',
  'just', 'should', 'now', 'what', 'which', 'who', 'whom', 'this', 'that', 'these', 'those', 'am', 'is',
  'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'having', 'do', 'does', 'did',
  'doing', 'shall', 'may', 'might', 'must', 'would', 'could', 'my', 'your', 'our', 'their', 'me', 'us',
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOP_WORDS.has(w));
}

export function chunkAgreementPages(pages: ExtractedPage[]): DocumentChunk[] {
  const chunks: DocumentChunk[] = [];
  for (const page of pages) {
    const rawParas = page.text
      .split(/\n{2,}/)
      .map((p) => p.replace(/\s+/g, ' ').trim())
      .filter((p) => p.length > 0);

    let paraIdx = 0;
    for (const para of rawParas) {
      if (para.length <= 1200) {
        paraIdx += 1;
        chunks.push({
          chunkId: `p${page.pageNumber}-para${paraIdx}`,
          pageNumber: page.pageNumber,
          paragraphLabel: `Paragraph ${paraIdx}`,
          text: para,
        });
      } else {
        // Split very long paragraphs on sentence boundaries while keeping exact page coordinate
        const sentences = para.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [para];
        let buffer = '';
        for (const s of sentences) {
          if ((buffer + ' ' + s).trim().length > 900 && buffer.length > 0) {
            paraIdx += 1;
            chunks.push({
              chunkId: `p${page.pageNumber}-para${paraIdx}`,
              pageNumber: page.pageNumber,
              paragraphLabel: `Paragraph ${paraIdx}`,
              text: buffer.trim(),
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
            text: buffer.trim(),
          });
        }
      }
    }
  }
  return chunks;
}

export function retrieveRelevantChunks(
  pages: ExtractedPage[],
  query: string,
  topK = 8,
): DocumentChunk[] {
  const chunks = chunkAgreementPages(pages);
  if (chunks.length === 0) return [];
  if (chunks.length <= topK) return chunks;

  const queryTokens = tokenize(query);
  const queryLower = query.toLowerCase();

  // Compute document frequency across chunks for BM25-style weighting
  const df = new Map<string, number>();
  const chunkTokensList = chunks.map((chunk) => {
    const tokens = tokenize(chunk.text);
    const unique = new Set(tokens);
    for (const t of unique) {
      df.set(t, (df.get(t) || 0) + 1);
    }
    return tokens;
  });

  const avgDl =
    chunkTokensList.reduce((acc, t) => acc + t.length, 0) / Math.max(1, chunkTokensList.length);
  const N = chunks.length;
  const k1 = 1.4;
  const b = 0.72;

  // Check if user asked for a specific clause/section number (e.g. "clause 5", "section 3.2")
  const clauseMatch = queryLower.match(/(?:clause|section|article|para|paragraph)\s*(\d+(?:\.\d+)?)/i);
  const requestedClause = clauseMatch ? clauseMatch[1] : null;

  const scored = chunks.map((chunk, idx) => {
    const tokens = chunkTokensList[idx];
    const dl = tokens.length || 1;
    const tfMap = new Map<string, number>();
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
    // Exact phrase boost
    if (queryLower.length > 6 && lowerText.includes(queryLower)) {
      score += 4;
    }
    // Clause number boost
    if (
      requestedClause &&
      new RegExp(`(^|\\s|clause\\s+|section\\s+|article\\s+)${requestedClause.replace('.', '\\.')}(\\s|\\.|\\:|\\)|$)`).test(
        lowerText,
      )
    ) {
      score += 5;
    }
    // Legal domain synonym boosts for common user questions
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
      score += 2.0;
    }

    return { chunk, score };
  });

  scored.sort((a, b) => b.score - a.score);
  const top = scored.filter((s) => s.score > 0).slice(0, topK).map((s) => s.chunk);
  // If lexical search finds nothing (broad overview question), supply opening + closing chunks
  if (top.length === 0) {
    return chunks.slice(0, Math.min(topK, chunks.length));
  }
  return top;
}

export function verifyQuoteInPages(
  pages: ExtractedPage[],
  quote: string,
  claimedPageNumber?: number | null,
): { verified: boolean; matchedPageNumber: number | null } {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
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
