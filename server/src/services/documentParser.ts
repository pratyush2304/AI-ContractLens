import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';

export interface ParsedDocument {
  text: string;
  fileType: 'pdf' | 'docx' | 'txt';
  pageCount?: number;
  wasTruncated: boolean;
}

const MAX_TEXT_LENGTH = 120_000;
const MAX_PDF_PAGES = 120;
const MAX_DOCX_ENTRIES = 500;
const MAX_DOCX_UNCOMPRESSED_BYTES = 25 * 1024 * 1024; // 25 MB zip-bomb guard
const PARSE_TIMEOUT_MS = 12_000;

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s. Try a smaller or simpler file.`));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function hasPdfMagicBytes(buffer: Buffer): boolean {
  const head = buffer.subarray(0, Math.min(buffer.length, 1024));
  return head.includes(Buffer.from('%PDF-'));
}

function hasZipMagicBytes(buffer: Buffer): boolean {
  return (
    buffer.length >= 4 &&
    buffer[0] === 0x50 &&
    buffer[1] === 0x4b &&
    (buffer[2] === 0x03 || buffer[2] === 0x05) &&
    (buffer[3] === 0x04 || buffer[3] === 0x06)
  );
}

/**
 * Inspects ZIP Central Directory headers without decompressing entries
 * to block DOCX zip bombs and confirm Word document structure.
 */
function inspectDocxZipSafety(buffer: Buffer): void {
  // Locate End of Central Directory (EOCD: 0x06054b50) near tail
  const searchStart = Math.max(0, buffer.length - 65_557);
  let eocdOffset = -1;
  for (let i = buffer.length - 22; i >= searchStart; i--) {
    if (
      buffer[i] === 0x50 &&
      buffer[i + 1] === 0x4b &&
      buffer[i + 2] === 0x05 &&
      buffer[i + 3] === 0x06
    ) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset === -1) {
    throw new Error('Invalid DOCX archive: missing ZIP directory header.');
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + 10);
  const cdSize = buffer.readUInt32LE(eocdOffset + 12);
  const cdOffset = buffer.readUInt32LE(eocdOffset + 16);

  if (totalEntries > MAX_DOCX_ENTRIES) {
    throw new Error(`DOCX archive exceeds safe entry limit (${MAX_DOCX_ENTRIES} entries).`);
  }
  if (cdOffset + cdSize > buffer.length) {
    throw new Error('Malformed DOCX archive structure.');
  }

  let cursor = cdOffset;
  let totalUncompressed = 0;
  let hasWordDocumentXml = false;

  for (let i = 0; i < totalEntries && cursor + 46 <= buffer.length; i++) {
    const sig = buffer.readUInt32LE(cursor);
    if (sig !== 0x02014b50) break;

    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const fileNameLen = buffer.readUInt16LE(cursor + 28);
    const extraLen = buffer.readUInt16LE(cursor + 30);
    const commentLen = buffer.readUInt16LE(cursor + 32);

    totalUncompressed += uncompressedSize;
    if (totalUncompressed > MAX_DOCX_UNCOMPRESSED_BYTES) {
      throw new Error('DOCX archive uncompressed content exceeds 25 MB safety limit.');
    }

    const nameEnd = cursor + 46 + fileNameLen;
    if (nameEnd <= buffer.length) {
      const entryName = buffer.subarray(cursor + 46, nameEnd).toString('utf8');
      if (entryName === 'word/document.xml') {
        hasWordDocumentXml = true;
      }
    }

    cursor += 46 + fileNameLen + extraLen + commentLen;
  }

  if (!hasWordDocumentXml) {
    throw new Error('File is a ZIP archive, not a valid Word (.docx) document.');
  }
}

function assertValidPlainTextBuffer(buffer: Buffer): void {
  if (buffer.includes(0x00)) {
    throw new Error('Binary file detected. Please upload a valid PDF, DOCX, or UTF-8 text contract.');
  }
  if (hasPdfMagicBytes(buffer) || hasZipMagicBytes(buffer)) {
    throw new Error('File content is binary (PDF/ZIP) and does not match a plain-text extension.');
  }
  // Reject Windows PE ("MZ"), ELF, PNG, JPEG signatures masquerading as .txt
  if (
    (buffer[0] === 0x4d && buffer[1] === 0x5a) ||
    (buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46) ||
    (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) ||
    (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff)
  ) {
    throw new Error('Unsupported binary content masquerading as a text file.');
  }
}

export async function parseUploadedContract(
  buffer: Buffer,
  originalName: string,
  mimeType: string
): Promise<ParsedDocument> {
  if (!buffer || buffer.length === 0) {
    throw new Error('Uploaded file is empty.');
  }

  const lower = originalName.toLowerCase();
  const isPdfDeclared = lower.endsWith('.pdf') || mimeType === 'application/pdf';
  const isDocxDeclared =
    lower.endsWith('.docx') ||
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const isTxtDeclared =
    lower.endsWith('.txt') || lower.endsWith('.md') || mimeType.startsWith('text/');

  let rawText = '';
  let fileType: 'pdf' | 'docx' | 'txt' = 'txt';
  let pageCount: number | undefined;

  if (isPdfDeclared) {
    if (!hasPdfMagicBytes(buffer)) {
      throw new Error('File content does not match a valid PDF signature (%PDF-). Please upload a genuine PDF.');
    }
    fileType = 'pdf';
    const uint8 = new Uint8Array(buffer);
    const pdf = await withTimeout(getDocumentProxy(uint8), PARSE_TIMEOUT_MS, 'PDF loading');
    if (pdf.numPages > MAX_PDF_PAGES) {
      throw new Error(`PDF has ${pdf.numPages} pages, exceeding the ${MAX_PDF_PAGES}-page safety limit.`);
    }
    const result = await withTimeout(
      extractText(pdf, { mergePages: true }),
      PARSE_TIMEOUT_MS,
      'PDF text extraction'
    );
    pageCount = result.totalPages;
    rawText = Array.isArray(result.text) ? result.text.join('\n\n') : result.text;
  } else if (isDocxDeclared) {
    if (!hasZipMagicBytes(buffer)) {
      throw new Error('File content does not match a valid Word (.docx) archive.');
    }
    inspectDocxZipSafety(buffer);
    fileType = 'docx';
    const result = await withTimeout(
      mammoth.extractRawText({ buffer }),
      PARSE_TIMEOUT_MS,
      'DOCX extraction'
    );
    rawText = result.value;
  } else if (isTxtDeclared) {
    assertValidPlainTextBuffer(buffer);
    fileType = 'txt';
    rawText = buffer.toString('utf-8');
  } else {
    throw new Error(
      'Unsupported file format. Please upload a valid PDF (.pdf), Word (.docx), or plain text (.txt) contract.'
    );
  }

  const normalized = normalizeContractText(rawText);
  if (normalized.length < 40) {
    throw new Error(
      'Could not extract readable text from this file. If this is a scanned PDF, please run OCR first or upload a text-based PDF/DOCX.'
    );
  }

  const wasTruncated = normalized.length > MAX_TEXT_LENGTH;
  return {
    text: normalized.slice(0, MAX_TEXT_LENGTH),
    fileType,
    pageCount,
    wasTruncated,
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
