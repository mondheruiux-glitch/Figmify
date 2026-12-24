import { AppError } from '../errors.js';

export const FILE_KEY_RE = /^[0-9a-zA-Z]{22,128}$/;

export function parseFigmaFileUrl(input: string): { fileKey: string; nodeId?: string } {
  let u: URL;
  try {
    u = new URL(input);
  } catch {
    throw new AppError('LMC-FIG-001', 'not a URL');
  }
  if (!/(^|\.)figma\.com$/.test(u.hostname)) throw new AppError('LMC-FIG-001', u.hostname);
  const parts = u.pathname.split('/').filter(Boolean);
  if (parts[0] !== 'design' && parts[0] !== 'file')
    throw new AppError('LMC-FIG-001', `/${parts[0] ?? ''}/ links are not Design files`);
  const fileKey = parts[2] === 'branch' && parts[3] ? parts[3] : parts[1];
  if (!fileKey || !FILE_KEY_RE.test(fileKey)) throw new AppError('LMC-FIG-001', 'no file key');
  const node = u.searchParams.get('node-id');
  return node && /^\d+[-:]\d+$/.test(node) ? { fileKey, nodeId: node.replace('-', ':') } : { fileKey };
}
