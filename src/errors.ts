export const ERROR_CODES = {
  'LMC-CFG-001': 'The configuration is invalid.',
  'LMC-CFG-002': 'A screen size is invalid. Use desktop, tablet, mobile or WIDTHxHEIGHT[@DPR][:mobile].',
  'LMC-CFG-003': 'Confirm you are authorized to capture this site by passing --authorized.',
  'LMC-CFG-004': 'The Figma contract file is missing or invalid. Run the Phase 0 contract recording again.',
  'LMC-CFG-005':
    'lmcap could not start: Node 24 or newer, macOS or Linux, and a finished first-run install are needed.',
  'LMC-FIG-001': 'The Figma link is not a Design file link (figma.com/design/...).',
  'LMC-FIG-002': 'Figma did not finish the capture within the polling limit.',
  'LMC-FIG-003': 'Figma reported that the capture failed.',
  'LMC-FIG-004': 'The Figma organizer has not been set up for this run. Run the setup script first.',
  'LMC-FIG-006':
    'Figma refused calls: the limit for this account is reached. Run /lmcap again later; it continues where it stopped.',
  'LMC-NAV-001': 'The page did not load in time.',
  'LMC-NAV-002': 'The site answered with an HTTP error.',
  'LMC-NAV-003': 'The page left the authorized site (redirect or navigation off scope).',
  'LMC-AUTH-001': 'The site needs a login, or the saved session expired. Run lmcap login.',
  'LMC-RDY-001': 'The page was not fully ready before the time limit; it was captured as it was.',
  'LMC-RDY-002':
    'Part of the page was still empty or hidden at capture time; the screen may show empty sections.',
  'LMC-CAP-001': 'The Figma capture script could not start in the page.',
  'LMC-CAP-002': 'The capture upload to Figma failed or timed out.',
  'LMC-CAP-003': 'The capture is larger than the 50 MB limit.',
  'LMC-CAP-004': 'The capture ID was already used. Request a new one.',
  'LMC-CAP-005': 'The capture ID is malformed.',
  'LMC-CAP-006': 'The capture is larger than the upload budget. lmcap retries it lighter.',
  'LMC-CAP-007': 'The page stayed blank, so it was not sent to Figma.',
  'LMC-RUN-001': 'No run matches. Start one with lmcap scan.',
  'LMC-RUN-002': 'The job is not in a state that allows this action.',
  'LMC-RUN-003': 'The scan stopped before it finished. Run the same scan command again.',
  'LMC-DMN-001': 'The lmcap daemon could not be reached or started.',
  'LMC-INT-001': 'An interaction step failed.',
  'LMC-INT-002': 'An interaction was refused because it could change data or leave the site.',
  'LMC-BLU-001': 'The blueprint is not valid for this run.',
  'LMC-TOK-001': 'The token set is not valid for this run.',
  'LMC-ORG-002': 'The script is too large for one use_figma call and has to be run in parts.',
  'LMC-TPL-001': 'A template piece is missing from the "for claude" page.',
  'LMC-TPL-002': 'A template piece is missing a layer that a run fills.',
  'LMC-TPL-003': 'The saved template has a layer type the installer does not know.',
  'LMC-ORG-005':
    'The file does not hold the code this step loads; nothing ran. It is sent again with its code.',
  'LMC-ORG-004': 'The kit is in use on screen pages; rebuilding it would detach those instances.',
  'LMC-ORG-003': 'No script is waiting for this step. Run lmcap organize-next for the next one.',
  'LMC-ORG-006': 'A step failed inside Figma.',
  'LMC-ORG-007': 'A step was left out because a step it needs did not finish.',
  'LMC-ORG-008': 'The file has not been checked since it last changed. Run lmcap audit.',
  'LMC-CAS-001': 'The case study content is not valid.',
  'LMC-KIT-001': 'The UI kit edit is not valid for this run.',
  'LMC-ORG-001': 'An organize step result is not in the expected shape, or a step ran out of order.',
} as const;

export type ErrorCode = keyof typeof ERROR_CODES;

export class AppError extends Error {
  override readonly name = 'AppError';
  constructor(
    readonly code: ErrorCode,
    readonly detail?: string,
    readonly retryable = false,
  ) {
    super(`${code}: ${ERROR_CODES[code]}${detail ? ` ${detail}` : ''}`);
  }
}

export function isAppError(e: unknown): e is AppError {
  return e instanceof AppError;
}

export function toAppError(e: unknown, fallback: ErrorCode, retryable = false): AppError {
  if (isAppError(e)) return e;
  const msg = e instanceof Error ? e.message : String(e);
  return new AppError(fallback, msg.slice(0, 300), retryable);
}
