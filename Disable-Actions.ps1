# .\Disable-Actions.ps1                    # dry run: lists what would change
# .\Disable-Actions.ps1 -Apply -CancelRuns # turns Actions off and cancels active runs
# If PowerShell blocks the script, run it with <script-name>.ps1 -Apply -CancelRuns.

# To undo it later, using the CSV the script saved:
# Import-Csv .\actions-off-diberry-<timestamp>.csv | Where-Object Result -eq 'disabled' |
#   ForEach-Object { gh api -X PUT "repos/$($_.Repo)/actions/permissions" -F enabled=true }

# Install powershell in Codespaces
# ```bash
# source /etc/os-release
# wget -q "https://packages.microsoft.com/config/$ID/$VERSION_ID/packages-microsoft-prod.deb"
# sudo dpkg -i packages-microsoft-prod.deb && rm packages-microsoft-prod.deb
# sudo apt-get update && sudo apt-get install -y powershell
# pwsh
# ```
# Before you run the Disable-Actions script in a Codespace
# ```pwsh
# $env:GITHUB_TOKEN = $null
# gh auth login
# gh auth status   # check that the token has the repo scope
# ```

param(
  [string]$Owner = 'diberry',
  [switch]$Apply,        # without this, nothing is changed
  [switch]$CancelRuns    # also cancel running/queued runs first
)

$log   = "actions-off-$Owner-$(Get-Date -Format yyyyMMdd-HHmmss).csv"
$repos = gh repo list $Owner --limit 1000 --no-archived --json nameWithOwner -q '.[].nameWithOwner'

$rows = foreach ($r in $repos) {
  $enabled = gh api "repos/$r/actions/permissions" --jq '.enabled' 2>$null
  if ($enabled -ne 'true') { Write-Host "skip      $r (already off or no access)"; continue }

  if (-not $Apply) {
    Write-Host "would disable  $r"
    [pscustomobject]@{ Repo = $r; Result = 'dry-run' }
    continue
  }

  if ($CancelRuns) {
    foreach ($s in 'in_progress','queued','waiting','pending') {
      gh run list -R $r --status $s --limit 100 --json databaseId -q '.[].databaseId' 2>$null |
        ForEach-Object { gh run cancel $_ -R $r | Out-Null }
    }
  }

  gh api -X PUT "repos/$r/actions/permissions" -F enabled=false 2>$null
  $result = if ($LASTEXITCODE -eq 0) { 'disabled' } else { 'failed' }
  Write-Host "$result  $r"
  [pscustomobject]@{ Repo = $r; Result = $result }
}

$rows | Export-Csv $log -NoTypeInformation
Write-Host "`nSaved $log"