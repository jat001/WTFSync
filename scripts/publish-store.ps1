[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [string]$PackageDirectory,
    [Parameter(Mandatory)]
    [string]$ProductId,
    [Parameter(Mandatory)]
    [string]$ReleaseNotesPath
)

$ErrorActionPreference = 'Stop'
$releaseNotes = ([string](Get-Content -LiteralPath $ReleaseNotesPath -Raw -Encoding utf8)).Trim()
if ($releaseNotes.Length -eq 0 -or $releaseNotes.Length -gt 1500) {
    throw 'Microsoft Store release notes must contain between 1 and 1500 characters.'
}
$packages = @(Get-ChildItem -LiteralPath $PackageDirectory -File -Filter '*.msix')
if ($packages.Count -ne 1) { throw 'Expected exactly one Store MSIX.' }
$package = $packages[0]
$metadata = Get-Content -LiteralPath "$($package.FullName).json" -Raw | ConvertFrom-Json
if ($metadata.package -cne $package.Name -or $metadata.signedForDevelopment -ne $false -or
    $metadata.sha256 -ne (Get-FileHash -LiteralPath $package.FullName -Algorithm SHA256).Hash) {
    throw 'The Store MSIX does not match the unsigned build artifact metadata.'
}
$packageVersion = [version]$metadata.packageVersion
$version = [version]::new($packageVersion.Major, $packageVersion.Minor, $packageVersion.Build)

foreach ($secret in 'AZURE_AD_TENANT_ID', 'AZURE_AD_APPLICATION_CLIENT_ID', 'AZURE_AD_APPLICATION_SECRET', 'SELLER_ID') {
    if ([string]::IsNullOrWhiteSpace([Environment]::GetEnvironmentVariable($secret))) {
        throw "Missing GitHub Actions secret: $secret."
    }
}
$sellerId = 0
if (-not [int]::TryParse($env:SELLER_ID, [ref]$sellerId) -or $sellerId -le 0) {
    throw 'SELLER_ID must be the numeric Seller ID from the Developer tab of Legal info in Partner Center account settings.'
}

function Invoke-StoreCli {
    & msstore @args
    if ($LASTEXITCODE -ne 0) { throw "Microsoft Store CLI command '$($args[0])' failed with exit code $LASTEXITCODE." }
}

Invoke-StoreCli reconfigure "--tenantId=$env:AZURE_AD_TENANT_ID" "--sellerId=$sellerId" `
    "--clientId=$env:AZURE_AD_APPLICATION_CLIENT_ID" "--clientSecret=$env:AZURE_AD_APPLICATION_SECRET" | Out-Null

$app = Invoke-StoreCli apps get $ProductId | ConvertFrom-Json
if ($app.id -ne $ProductId -or -not $app.lastPublishedApplicationSubmission.id) {
    throw 'Publish the first Microsoft Store submission in Partner Center before using this update workflow.'
}
$submission = Invoke-StoreCli submission get $ProductId | ConvertFrom-Json

if ($app.pendingApplicationSubmission.id) {
    $committed = @('CommitStarted', 'PreProcessing', 'Certification', 'PendingPublication', 'Publishing', 'Release', 'Published')
    if ($submission.status -in $committed -and $submission.targetPublishMode -eq 'Immediate' -and
        $package.Name -in $submission.applicationPackages.fileName) {
        Write-Output "Microsoft Store submission $($submission.id) already contains $($package.Name) and is $($submission.status)."
        return
    }
    # The CLI recreates an existing pending submission when publishing an update.
    throw "Microsoft Store submission $($app.pendingApplicationSubmission.id) is still pending. Resolve it in Partner Center before rerunning."
}
if ($submission.id -ne $app.lastPublishedApplicationSubmission.id) {
    throw 'The Microsoft Store submission changed during verification. Rerun the job.'
}

foreach ($previous in $submission.applicationPackages) {
    $parsed = $null
    if (($previous.architecture -and $previous.architecture -ne 'x64') -or
        -not [version]::TryParse($previous.version, [ref]$parsed) -or $parsed.Build -lt 0) { continue }
    # Microsoft Store can assign the last version component after publication.
    $previousVersion = [version]::new($parsed.Major, $parsed.Minor, $parsed.Build)
    if ($previousVersion -eq $version) {
        Write-Output "Microsoft Store already has package version $previousVersion."
        return
    }
    if ($previousVersion -gt $version) {
        throw "Package version $version is older than the published Store version $previousVersion."
    }
}

Invoke-StoreCli publish $package.FullName --appId $ProductId --noCommit
$draft = Invoke-StoreCli submission get $ProductId | ConvertFrom-Json
if ($draft.status -ne 'PendingCommit' -or $package.Name -notin $draft.applicationPackages.fileName) {
    throw 'The Microsoft Store draft does not contain the uploaded MSIX.'
}
$listings = @($draft.listings.PSObject.Properties.Value | ForEach-Object { $_.baseListing } | Where-Object { $_ })
if ($listings.Count -eq 0) { throw 'The Microsoft Store draft has no listings for the release notes.' }
foreach ($listing in $listings) {
    $listing | Add-Member -NotePropertyName releaseNotes -NotePropertyValue $releaseNotes -Force
}
if ($draft.targetPublishMode -ne 'Immediate') {
    $draft | Add-Member -NotePropertyName targetPublishMode -NotePropertyValue Immediate -Force
    if ($draft.PSObject.Properties['targetPublishDate']) { $draft.targetPublishDate = $null }
}
$submissionPath = Join-Path $env:RUNNER_TEMP 'store-submission.json'
$draft | ConvertTo-Json -Depth 100 | Set-Content -LiteralPath $submissionPath -Encoding utf8NoBOM
try {
    Invoke-StoreCli submission update $ProductId $submissionPath | Out-Null
} finally {
    Remove-Item -LiteralPath $submissionPath
}
Invoke-StoreCli submission publish $ProductId
