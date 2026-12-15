import { NextRequest, NextResponse } from 'next/server';
import { allowPublicScriptAccess, getAppUrl, getDefaultSignedUrlTtlSeconds } from '@/lib/env';
import { PS_TLS_PREAMBLE, psSingleQuote } from '@/lib/powershell';
import { checkRateLimit, extractClientIp } from '@/lib/rate-limit';
import { buildSignedUrlWithExp, verifySignature } from '@/lib/signing';

const TEXT_HEADERS = {
  'Content-Type': 'text/plain; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
};

export function generateLoaderScript(request: NextRequest): NextResponse {
  try {
    const ip = extractClientIp(request.headers);
    const rate = checkRateLimit(`loader:${ip}`, {
      limit: 60,
      windowMs: 60_000,
    });

    if (!rate.allowed) {
      return new NextResponse(
        'Write-Host "Too many requests. Please try again later." -ForegroundColor Red\n',
        {
          status: 429,
          headers: {
            ...TEXT_HEADERS,
            'Retry-After': String(rate.retryAfterSeconds),
          },
        }
      );
    }

    const { searchParams } = request.nextUrl;
    const expParam = searchParams.get('exp');
    const sigParam = searchParams.get('sig');

    let effectiveExp: number;
    const verification = verifySignature('menu:loader', expParam, sigParam);

    if (verification.valid) {
      effectiveExp = verification.exp;
    } else if (allowPublicScriptAccess()) {
      effectiveExp = Math.floor(Date.now() / 1000) + getDefaultSignedUrlTtlSeconds();
    } else {
      const reasonMsg =
        verification.reason === 'expired'
          ? 'This temporary link has expired. Please generate a new command from the admin panel.'
          : 'Unauthorized: a valid temporary signature is required.';

      return new NextResponse(
        `Write-Host ${psSingleQuote(reasonMsg)} -ForegroundColor Red\n`,
        {
          status: 401,
          headers: TEXT_HEADERS,
        }
      );
    }

    const baseUrl = getAppUrl();
    const enMenuUrl = buildSignedUrlWithExp(baseUrl, '/s/menu/en', 'menu:en', effectiveExp);
    const zhMenuUrl = buildSignedUrlWithExp(baseUrl, '/s/menu/zh', 'menu:zh', effectiveExp);

    const loaderScript = `# PowerShell Scripts Manager - Language Detector
$ErrorActionPreference = 'Stop'
${PS_TLS_PREAMBLE}

# Detect system language
$systemLang = (Get-Culture).Name

# Select pre-signed menu URL for detected language
$lang = 'en'
$menuUrl = ${psSingleQuote(enMenuUrl)}
if ($systemLang -match '^zh') {
    $lang = 'zh'
    $menuUrl = ${psSingleQuote(zhMenuUrl)}
}

# Load the menu in detected language
Write-Host ("Loading scripts manager (" + $lang + ")...") -ForegroundColor Cyan
try {
    $menuScript = Invoke-RestMethod -Uri $menuUrl
    Invoke-Expression $menuScript
} catch {
    Write-Host ("Error loading scripts manager: " + $_) -ForegroundColor Red
}
`;

    return new NextResponse(loaderScript, {
      headers: TEXT_HEADERS,
    });
  } catch (error) {
    console.error('[script-loader] Error generating loader:', error);
    return new NextResponse(
      'Write-Host "Error loading scripts" -ForegroundColor Red\n',
      {
        status: 500,
        headers: TEXT_HEADERS,
      }
    );
  }
}
