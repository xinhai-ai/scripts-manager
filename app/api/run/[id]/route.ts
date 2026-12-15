import { after, NextRequest, NextResponse } from 'next/server';
import {
  allowPublicScriptAccess,
  getAppUrl,
  getDefaultSignedUrlTtlSeconds,
} from '@/lib/env';
import {
  assertSafePowerShellUrl,
  isValidUuid,
  PS_TLS_PREAMBLE,
  psSingleQuote,
} from '@/lib/powershell';
import { prisma } from '@/lib/prisma';
import { checkRateLimit, extractClientIp } from '@/lib/rate-limit';
import {
  buildSignedUrlWithExp,
  createSignatureWithExp,
  verifySignature,
} from '@/lib/signing';

const TEXT_HEADERS = {
  'Content-Type': 'text/plain; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
};

function generateScriptWrapper(
  script: {
    id: string;
    content: string;
    requireAdmin: boolean;
    bypassExecutionPolicy: boolean;
  },
  baseUrl: string,
  effectiveExp: number
): string {
  let finalScript = `# PowerShell Script Wrapper\n${PS_TLS_PREAMBLE}\n\n`;

  if (script.bypassExecutionPolicy) {
    finalScript += `# Bypass Execution Policy
Set-ExecutionPolicy Bypass -Scope Process -Force

`;
  }

  if (script.requireAdmin) {
    const signedScriptUrl = assertSafePowerShellUrl(
      buildSignedUrlWithExp(
        baseUrl,
        `/api/run/${script.id}`,
        `run:${script.id}`,
        effectiveExp
      )
    );

    finalScript += `# Check and Request Admin Rights
if (-NOT ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole] 'Administrator')) {
    Write-Host ''
    Write-Host '========================================' -ForegroundColor Yellow
    Write-Host '  Requesting Administrator Rights' -ForegroundColor Yellow
    Write-Host '========================================' -ForegroundColor Yellow
    Write-Host ''
    Write-Host 'This script requires administrator privileges.' -ForegroundColor Cyan
    Write-Host 'Restarting with elevated permissions...' -ForegroundColor Cyan
    Write-Host ''

    try {
        $psExe = if ($PSVersionTable.PSEdition -eq 'Core') { 'pwsh' } else { 'powershell' }
        $scriptUrl = ${psSingleQuote(signedScriptUrl)}
        $elevatedCmd = "[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12; Invoke-Expression (Invoke-RestMethod -Uri '$scriptUrl')"
        Start-Process -FilePath $psExe -Verb RunAs -ArgumentList '-NoExit', '-Command', $elevatedCmd
        return
    } catch {
        Write-Host ('Failed to request administrator rights: ' + $_) -ForegroundColor Red
        Write-Host ''
        Write-Host 'Please manually run PowerShell as Administrator and try again.' -ForegroundColor Yellow
        return
    }
}

Write-Host 'Running with administrator privileges' -ForegroundColor Green
Write-Host ''

`;
  }

  const fileSig = createSignatureWithExp('file:*', effectiveExp);

  finalScript += `# Domain Configuration
$domain = ${psSingleQuote(baseUrl)}

# Helper Functions
$scriptFileExp = ${psSingleQuote(String(fileSig.exp))}
$scriptFileSig = ${psSingleQuote(fileSig.sig)}

function Download-File {
    param(
        [Parameter(Mandatory = $true)]
        [string]$Url,
        [Parameter(Mandatory = $true)]
        [string]$OutputPath
    )
    try {
        Write-Host ('Downloading from ' + $Url + '...') -ForegroundColor Cyan
        $invokeParams = @{
            Uri     = $Url
            OutFile = $OutputPath
        }
        if ($PSVersionTable.PSVersion.Major -lt 6) {
            $invokeParams['UseBasicParsing'] = $true
        }
        $filesPrefix = $domain + '/api/files/'
        if ($Url.StartsWith($filesPrefix, [System.StringComparison]::OrdinalIgnoreCase) -and ($Url -notmatch '(^|[?&])sig=')) {
            $invokeParams['Headers'] = @{
                'X-File-Exp' = $scriptFileExp
                'X-File-Sig' = $scriptFileSig
            }
        }
        Invoke-WebRequest @invokeParams
        Write-Host ('Downloaded to ' + $OutputPath) -ForegroundColor Green
    } catch {
        Write-Host ('Download failed: ' + $_) -ForegroundColor Red
    }
}

# User Script
${script.content}
`;

  return finalScript;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    if (!isValidUuid(id)) {
      return new NextResponse(
        `Write-Host ${psSingleQuote('Invalid script ID format.')} -ForegroundColor Red\n`,
        {
          status: 400,
          headers: TEXT_HEADERS,
        }
      );
    }

    const ip = extractClientIp(request.headers);
    const rate = checkRateLimit(`run:${ip}`, {
      limit: 120,
      windowMs: 60_000,
    });

    if (!rate.allowed) {
      return new NextResponse(
        `Write-Host ${psSingleQuote('Too many requests. Please try again later.')} -ForegroundColor Red\n`,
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
    const verification = verifySignature(`run:${id}`, expParam, sigParam);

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

    const script = await prisma.script.findUnique({
      where: { id },
      select: {
        id: true,
        content: true,
        requireAdmin: true,
        bypassExecutionPolicy: true,
      },
    });

    if (!script) {
      return new NextResponse(
        `Write-Host ${psSingleQuote('Script not found.')} -ForegroundColor Red\n`,
        {
          status: 404,
          headers: TEXT_HEADERS,
        }
      );
    }

    const clientIp = ip;
    after(async () => {
      try {
        await prisma.scriptUsage.create({
          data: {
            scriptId: script.id,
            ip: clientIp,
          },
        });
      } catch (err) {
        console.error('[api:run] Failed to record script usage:', err);
      }
    });

    const baseUrl = getAppUrl();
    const finalScript = generateScriptWrapper(script, baseUrl, effectiveExp);

    return new NextResponse(finalScript, {
      headers: TEXT_HEADERS,
    });
  } catch (error) {
    console.error('[api:run] Error delivering script:', error);
    return new NextResponse(
      `Write-Host ${psSingleQuote('Internal server error while loading script.')} -ForegroundColor Red\n`,
      {
        status: 500,
        headers: TEXT_HEADERS,
      }
    );
  }
}
