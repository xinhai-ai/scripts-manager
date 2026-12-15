const CONTROL_CHARS_REGEX = /[\u0000-\u001F\u007F]/g;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SAFE_POWERSHELL_URL_REGEX = /^https?:\/\/[A-Za-z0-9._~:/?&=+-]+$/;

/**
 * Strip control characters (including CR/LF and ANSI ESC) so untrusted text
 * cannot break out of a PowerShell single-line literal or inject terminal escapes.
 */
export function sanitizePowerShellText(value: string): string {
  return value.replace(CONTROL_CHARS_REGEX, ' ').trim();
}

/**
 * Safely format a string as a PowerShell single-quoted literal.
 * In PowerShell, single-quoted strings are completely verbatim:
 * variables ($x), subexpressions ($(...)), and backtick escapes are NOT evaluated.
 * Only single quotes need doubling ('').
 */
export function psSingleQuote(value: string): string {
  const cleaned = sanitizePowerShellText(value);
  return `'${cleaned.replace(/'/g, "''")}'`;
}

/**
 * Validate that a URL contains only strict RFC-safe characters with zero quotes,
 * spaces, semicolons, dollar signs, backticks, or control chars so it can be
 * embedded safely in a plain PowerShell `-Command` string without `-EncodedCommand`
 * (which AV/EDR engines commonly flag as obfuscation).
 */
export function assertSafePowerShellUrl(url: string): string {
  if (!SAFE_POWERSHELL_URL_REGEX.test(url)) {
    throw new Error('Unsafe URL for PowerShell command embedding.');
  }
  return url;
}

/**
 * Encode a PowerShell command string as UTF-16LE Base64 for use with
 * `powershell -EncodedCommand <base64>`.
 */
export function encodePowerShellCommand(command: string): string {
  return Buffer.from(command, 'utf16le').toString('base64');
}

export function isValidUuid(id: string): boolean {
  return UUID_REGEX.test(id);
}

/**
 * Standard TLS 1.2+ preamble for older Windows PowerShell 5.1 hosts.
 */
export const PS_TLS_PREAMBLE =
  '[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12';
