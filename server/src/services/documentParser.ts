import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';

export interface ParsedDocument {
  text: string;
  fileType: 'pdf' | 'docx' | 'txt';
  pageCount?: number;
}

const MAX_TEXT_LENGTH = 150_000;

export async function parseUploadedContract(
  buffer: Buffer,
  originalName: string,
  mimeType: string
): Promise<ParsedDocument> {
  const lower = originalName.toLowerCase();

  let rawText = '';
  let fileType: 'pdf' | 'docx' | 'txt' = 'txt';
  let pageCount: number | undefined;

  if (lower.endsWith('.pdf') || mimeType === 'application/pdf') {
    fileType = 'pdf';
    const uint8 = new Uint8Array(buffer);
    const pdf = await getDocumentProxy(uint8);
    const result = await extractText(pdf, { mergePages: true });
    pageCount = result.totalPages;
    rawText = Array.isArray(result.text) ? result.text.join('\n\n') : result.text;
  } else if (
    lower.endsWith('.docx') ||
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    fileType = 'docx';
    const result = await mammoth.extractRawText({ buffer });
    rawText = result.value;
  } else if (lower.endsWith('.txt') || lower.endsWith('.md') || mimeType.startsWith('text/')) {
    fileType = 'txt';
    rawText = buffer.toString('utf-8');
  } else {
    throw new Error('Unsupported file format. Please upload a PDF (.pdf), Word (.docx), or plain text (.txt) contract.');
  }

  const normalized = normalizeContractText(rawText);
  if (normalized.length < 40) {
    throw new Error(
      'Could not extract readable text from this file. If this is a scanned PDF, please run OCR first or upload a text-based PDF/DOCX.'
    );
  }

  return {
    text: normalized.slice(0, MAX_TEXT_LENGTH),
    fileType,
    pageCount,
  };
}

export function normalizeContractText(input: string): string {
  return input
    .replace(/\r\n/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
