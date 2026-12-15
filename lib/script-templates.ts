export const SCRIPT_TEMPLATES = {
  executeCommand: `# Execute a command safely
$argsList = @('/c', 'echo', 'Hello from PowerShell')
& cmd.exe @argsList
Write-Host "Exit code: $LASTEXITCODE"
`,
  downloadAndRun: `# Download and execute a file
$url = "$domain/api/files/FILE_ID"
$outputPath = Join-Path $env:TEMP 'downloaded-file.exe'

Download-File -Url $url -OutputPath $outputPath

if (Test-Path -LiteralPath $outputPath) {
    Write-Host 'Executing downloaded file...' -ForegroundColor Green
    Start-Process -FilePath $outputPath -Wait
    Remove-Item -LiteralPath $outputPath -Force
} else {
    Write-Host 'Download failed!' -ForegroundColor Red
}
`,
  createFolder: `# Create a folder
$folderPath = 'C:\\MyFolder'

if (-not (Test-Path -LiteralPath $folderPath)) {
    New-Item -ItemType Directory -Path $folderPath | Out-Null
    Write-Host "Folder created: $folderPath" -ForegroundColor Green
} else {
    Write-Host "Folder already exists: $folderPath" -ForegroundColor Yellow
}
`,
  setEnvVariable: `# Set an environment variable
$varName = 'MY_VARIABLE'
$varValue = 'MyValue'

[System.Environment]::SetEnvironmentVariable($varName, $varValue, [System.EnvironmentVariableTarget]::User)
Write-Host "Environment variable set: $varName = $varValue" -ForegroundColor Green
`,
  registryEdit: `# Edit registry (requires admin rights for HKLM)
$regPath = 'HKCU:\\Software\\MyApp'
$regName = 'Setting'
$regValue = 'Value'

if (-not (Test-Path -LiteralPath $regPath)) {
    New-Item -Path $regPath -Force | Out-Null
}

Set-ItemProperty -LiteralPath $regPath -Name $regName -Value $regValue
Write-Host "Registry value set: $regPath\\$regName = $regValue" -ForegroundColor Green
`,
  serviceControl: `# Control a Windows service
$serviceName = 'YourServiceName'

$service = Get-Service -Name $serviceName -ErrorAction SilentlyContinue

if ($service) {
    if ($service.Status -eq 'Running') {
        Write-Host "Stopping service: $serviceName" -ForegroundColor Yellow
        Stop-Service -Name $serviceName -Force
    } else {
        Write-Host "Starting service: $serviceName" -ForegroundColor Green
        Start-Service -Name $serviceName
    }
} else {
    Write-Host "Service not found: $serviceName" -ForegroundColor Red
}
`,
} as const;

export type ScriptTemplateKey = keyof typeof SCRIPT_TEMPLATES;
