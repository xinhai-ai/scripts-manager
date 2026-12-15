import { NextRequest, NextResponse } from 'next/server';
import {
  allowPublicScriptAccess,
  getAppUrl,
  getDefaultSignedUrlTtlSeconds,
} from '@/lib/env';
import { type Language, t } from '@/lib/i18n';
import { PS_TLS_PREAMBLE, psSingleQuote } from '@/lib/powershell';
import { prisma } from '@/lib/prisma';
import { checkRateLimit, extractClientIp } from '@/lib/rate-limit';
import { buildSignedUrlWithExp, verifySignature } from '@/lib/signing';

const TEXT_HEADERS = {
  'Content-Type': 'text/plain; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
  'Cache-Control': 'no-store',
};

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ lang: string }> }
) {
  try {
    const ip = extractClientIp(request.headers);
    const rate = checkRateLimit(`menu:${ip}`, {
      limit: 60,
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

    const { lang: langParam } = await params;
    if (langParam !== 'zh' && langParam !== 'en') {
      return new NextResponse(
        `Write-Host ${psSingleQuote('Invalid language parameter.')} -ForegroundColor Red\n`,
        {
          status: 400,
          headers: TEXT_HEADERS,
        }
      );
    }

    const lang: Language = langParam;
    const scope = lang === 'zh' ? 'menu:zh' : 'menu:en';

    const { searchParams } = request.nextUrl;
    const expParam = searchParams.get('exp');
    const sigParam = searchParams.get('sig');

    let effectiveExp: number;
    const verification = verifySignature(scope, expParam, sigParam);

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

    const scripts = await prisma.script.findMany({
      select: {
        id: true,
        name: true,
        description: true,
        category: {
          select: {
            name: true,
            order: true,
          },
        },
      },
    });

    if (scripts.length === 0) {
      return new NextResponse(
        `Write-Host ${psSingleQuote(t(lang, 'psNoScriptsAvailable'))} -ForegroundColor Yellow\n`,
        {
          headers: TEXT_HEADERS,
        }
      );
    }

    // Sort by category order first, then category name, then script name
    const sortedScripts = [...scripts].sort((a, b) => {
      const aOrder = a.category?.order ?? Number.MAX_SAFE_INTEGER;
      const bOrder = b.category?.order ?? Number.MAX_SAFE_INTEGER;

      if (aOrder !== bOrder) {
        return aOrder - bOrder;
      }

      const aCatName = a.category?.name ?? '';
      const bCatName = b.category?.name ?? '';
      if (aCatName !== bCatName) {
        return aCatName.localeCompare(bCatName);
      }

      return a.name.localeCompare(b.name);
    });

    const baseUrl = getAppUrl();

    const uncategorizedScripts = sortedScripts.filter((script) => !script.category);
    const categorizedScripts = sortedScripts.filter((script) => Boolean(script.category));

    const groupedScripts = categorizedScripts.reduce(
      (acc, script) => {
        const categoryName = script.category!.name;
        if (!acc[categoryName]) {
          acc[categoryName] = [];
        }
        acc[categoryName].push(script);
        return acc;
      },
      {} as Record<string, typeof scripts>
    );

    const categories = Object.keys(groupedScripts);
    const errorPrefix = t(lang, 'psErrorExecuting', { error: '' });
    const pressAnyKeyLabel = psSingleQuote(t(lang, 'psPressAnyKey'));
    const selectScriptLabel = psSingleQuote(t(lang, 'psSelectScript'));
    const invalidSelectionLabel = psSingleQuote(t(lang, 'psInvalidSelection'));
    const backToCategoriesLabel = psSingleQuote(`[0] ${t(lang, 'psBackToCategories')}`);
    const exitLabel = psSingleQuote(`[0] ${t(lang, 'psExit')}`);
    const goodbyeLabel = psSingleQuote(t(lang, 'psGoodbye'));
    const managerTitleLabel = psSingleQuote(`     ${t(lang, 'psScriptsManager')}`);
    const errorPrefixLiteral = psSingleQuote(errorPrefix);

    // Uncategorized script execution functions
    let uncategorizedFunctions = '';
    uncategorizedScripts.forEach((script, index) => {
      const signedRunUrl = buildSignedUrlWithExp(
        baseUrl,
        `/api/run/${script.id}`,
        `run:${script.id}`,
        effectiveExp
      );
      const executingLabel = psSingleQuote(t(lang, 'psExecuting', { name: script.name }));

      uncategorizedFunctions += `\nfunction Execute-UncategorizedScript${index + 1} {\n`;
      uncategorizedFunctions += `    Write-Host ''\n`;
      uncategorizedFunctions += `    Write-Host ${executingLabel} -ForegroundColor Yellow\n`;
      uncategorizedFunctions += `    Write-Host ''\n`;
      uncategorizedFunctions += `    try {\n`;
      uncategorizedFunctions += `        $scriptContent = Invoke-RestMethod -Uri ${psSingleQuote(signedRunUrl)}\n`;
      uncategorizedFunctions += `        Invoke-Expression $scriptContent\n`;
      uncategorizedFunctions += `    } catch {\n`;
      uncategorizedFunctions += `        Write-Host (${errorPrefixLiteral} + $_) -ForegroundColor Red\n`;
      uncategorizedFunctions += `    }\n`;
      uncategorizedFunctions += `    Write-Host ''\n`;
      uncategorizedFunctions += `    Write-Host ${pressAnyKeyLabel}\n`;
      uncategorizedFunctions += `    $null = $Host.UI.RawUI.ReadKey('NoEcho,IncludeKeyDown')\n`;
      uncategorizedFunctions += `    Show-MainMenu\n`;
      uncategorizedFunctions += `}\n`;
    });

    // Main menu display items
    let mainMenuDisplay = '';
    let menuIndex = 1;

    uncategorizedScripts.forEach((script) => {
      mainMenuDisplay += `    Write-Host ${psSingleQuote(`[${menuIndex}] ${script.name}`)} -ForegroundColor Green\n`;
      if (script.description) {
        mainMenuDisplay += `    Write-Host ${psSingleQuote(`    ${script.description}`)} -ForegroundColor Gray\n`;
      }
      menuIndex++;
    });

    if (uncategorizedScripts.length > 0 && categories.length > 0) {
      mainMenuDisplay += `    Write-Host ''\n`;
    }

    const categoryStartIndex = menuIndex;
    categories.forEach((category) => {
      const count = groupedScripts[category].length;
      const scriptText =
        count === 1
          ? t(lang, 'scriptsCount', { count })
          : t(lang, 'scriptsCountPlural', { count });
      mainMenuDisplay += `    Write-Host ${psSingleQuote(`[${menuIndex}] ${category} (${scriptText})`)} -ForegroundColor Cyan\n`;
      menuIndex++;
    });

    // Category submenu functions
    let categoryFunctions = '';
    categories.forEach((category, catIndex) => {
      const categoryScripts = groupedScripts[category];

      categoryFunctions += `\nfunction Show-Category${catIndex + 1} {\n`;
      categoryFunctions += `    Clear-Host\n`;
      categoryFunctions += `    Write-Host '========================================' -ForegroundColor Cyan\n`;
      categoryFunctions += `    Write-Host ${psSingleQuote(`     ${category}`)} -ForegroundColor Cyan\n`;
      categoryFunctions += `    Write-Host '========================================' -ForegroundColor Cyan\n`;
      categoryFunctions += `    Write-Host ''\n\n`;

      categoryScripts.forEach((script, scriptIndex) => {
        categoryFunctions += `    Write-Host ${psSingleQuote(`[${scriptIndex + 1}] ${script.name}`)} -ForegroundColor Green\n`;
        if (script.description) {
          categoryFunctions += `    Write-Host ${psSingleQuote(`    ${script.description}`)} -ForegroundColor Gray\n`;
        }
      });

      categoryFunctions += `    Write-Host ''\n`;
      categoryFunctions += `    Write-Host ${backToCategoriesLabel} -ForegroundColor Yellow\n`;
      categoryFunctions += `    Write-Host ''\n\n`;
      categoryFunctions += `    $choice = Read-Host ${selectScriptLabel}\n\n`;
      categoryFunctions += `    switch ($choice) {\n`;

      categoryScripts.forEach((script, scriptIndex) => {
        const signedRunUrl = buildSignedUrlWithExp(
          baseUrl,
          `/api/run/${script.id}`,
          `run:${script.id}`,
          effectiveExp
        );
        const executingLabel = psSingleQuote(t(lang, 'psExecuting', { name: script.name }));

        categoryFunctions += `        '${scriptIndex + 1}' {\n`;
        categoryFunctions += `            Write-Host ''\n`;
        categoryFunctions += `            Write-Host ${executingLabel} -ForegroundColor Yellow\n`;
        categoryFunctions += `            Write-Host ''\n`;
        categoryFunctions += `            try {\n`;
        categoryFunctions += `                $scriptContent = Invoke-RestMethod -Uri ${psSingleQuote(signedRunUrl)}\n`;
        categoryFunctions += `                Invoke-Expression $scriptContent\n`;
        categoryFunctions += `            } catch {\n`;
        categoryFunctions += `                Write-Host (${errorPrefixLiteral} + $_) -ForegroundColor Red\n`;
        categoryFunctions += `            }\n`;
        categoryFunctions += `            Write-Host ''\n`;
        categoryFunctions += `            Write-Host ${pressAnyKeyLabel}\n`;
        categoryFunctions += `            $null = $Host.UI.RawUI.ReadKey('NoEcho,IncludeKeyDown')\n`;
        categoryFunctions += `            Show-Category${catIndex + 1}\n`;
        categoryFunctions += `        }\n`;
      });

      categoryFunctions += `        '0' {\n`;
      categoryFunctions += `            Show-MainMenu\n`;
      categoryFunctions += `        }\n`;
      categoryFunctions += `        default {\n`;
      categoryFunctions += `            Write-Host ${invalidSelectionLabel} -ForegroundColor Red\n`;
      categoryFunctions += `            Start-Sleep -Seconds 1\n`;
      categoryFunctions += `            Show-Category${catIndex + 1}\n`;
      categoryFunctions += `        }\n`;
      categoryFunctions += `    }\n`;
      categoryFunctions += `}\n`;
    });

    // Main menu function
    let mainMenuFunction = `\nfunction Show-MainMenu {\n`;
    mainMenuFunction += `    Clear-Host\n`;
    mainMenuFunction += `    Write-Host '========================================' -ForegroundColor Cyan\n`;
    mainMenuFunction += `    Write-Host ${managerTitleLabel} -ForegroundColor Cyan\n`;
    mainMenuFunction += `    Write-Host '========================================' -ForegroundColor Cyan\n`;
    mainMenuFunction += `    Write-Host ''\n\n`;
    mainMenuFunction += mainMenuDisplay;
    mainMenuFunction += `    Write-Host ''\n`;
    mainMenuFunction += `    Write-Host ${exitLabel} -ForegroundColor Red\n`;
    mainMenuFunction += `    Write-Host ''\n\n`;
    mainMenuFunction += `    $choice = Read-Host ${selectScriptLabel}\n\n`;
    mainMenuFunction += `    switch ($choice) {\n`;

    uncategorizedScripts.forEach((_, index) => {
      mainMenuFunction += `        '${index + 1}' {\n`;
      mainMenuFunction += `            Execute-UncategorizedScript${index + 1}\n`;
      mainMenuFunction += `        }\n`;
    });

    categories.forEach((_, index) => {
      mainMenuFunction += `        '${categoryStartIndex + index}' {\n`;
      mainMenuFunction += `            Show-Category${index + 1}\n`;
      mainMenuFunction += `        }\n`;
    });

    mainMenuFunction += `        '0' {\n`;
    mainMenuFunction += `            Write-Host ${goodbyeLabel} -ForegroundColor Yellow\n`;
    mainMenuFunction += `            return\n`;
    mainMenuFunction += `        }\n`;
    mainMenuFunction += `        default {\n`;
    mainMenuFunction += `            Write-Host ${invalidSelectionLabel} -ForegroundColor Red\n`;
    mainMenuFunction += `            Start-Sleep -Seconds 1\n`;
    mainMenuFunction += `            Show-MainMenu\n`;
    mainMenuFunction += `        }\n`;
    mainMenuFunction += `    }\n`;
    mainMenuFunction += `}\n`;

    const menuScript = `# PowerShell Scripts Manager
${PS_TLS_PREAMBLE}
${uncategorizedFunctions}
${categoryFunctions}
${mainMenuFunction}

# Start the menu
Show-MainMenu
`;

    return new NextResponse(menuScript, {
      headers: TEXT_HEADERS,
    });
  } catch (error) {
    console.error('[s/menu] Error generating menu:', error);
    return new NextResponse(
      `Write-Host ${psSingleQuote('Error loading scripts')} -ForegroundColor Red\n`,
      {
        status: 500,
        headers: TEXT_HEADERS,
      }
    );
  }
}
