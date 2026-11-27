param(
  [Parameter(Mandatory = $true)][string]$EnvFile,
  [Parameter(Mandatory = $true)][string]$DatabaseUrl
)

if (-not (Test-Path -LiteralPath $EnvFile)) {
  throw "Env file not found: $EnvFile"
}

$content = Get-Content -LiteralPath $EnvFile -Raw
if ($null -eq $content) { $content = '' }

if ($content -match '(?m)^DATABASE_URL=') {
  $content = [regex]::Replace($content, '(?m)^DATABASE_URL=.*$', "DATABASE_URL=$DatabaseUrl")
} else {
  if ($content.Length -gt 0 -and -not $content.EndsWith("`n")) {
    $content += "`n"
  }
  $content += "DATABASE_URL=$DatabaseUrl`n"
}

Set-Content -LiteralPath $EnvFile -Value $content -NoNewline
Write-Output "DATABASE_URL updated"
