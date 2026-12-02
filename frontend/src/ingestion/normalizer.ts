// Text normalization: collapse whitespace, strip control chars, preserve structure.
export function normalizeText(input: string): string {
  return input
    .replace(/\r\n/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/[\u200b\u200e\u200f\uFEFF]/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

// Format-preserving normalization for code and structured content.
export function normalizePreserving(input: string): string {
  return input
    .replace(/\r\n/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/\uFEFF/g, '')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim();
}
