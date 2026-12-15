import { NextRequest, NextResponse } from 'next/server';
import { getAppUrl } from '@/lib/env';
import { generateLoaderScript } from '@/lib/script-loader';

const CLI_USER_AGENT_REGEX = /PowerShell|WindowsPowerShell|curl|Wget/i;

export async function GET(request: NextRequest) {
  const userAgent = request.headers.get('user-agent') ?? '';

  if (CLI_USER_AGENT_REGEX.test(userAgent)) {
    return generateLoaderScript(request);
  }

  let redirectBase: string;
  try {
    redirectBase = getAppUrl();
  } catch {
    redirectBase = request.nextUrl.origin;
  }

  return NextResponse.redirect(new URL('/login', redirectBase));
}
