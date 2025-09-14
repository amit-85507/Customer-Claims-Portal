$proc = Start-Process -FilePath 'node' -ArgumentList 'index.js' -PassThru
Start-Sleep -Seconds 2
try {
  $resp = Invoke-WebRequest -Uri 'http://localhost:3000' -UseBasicParsing -TimeoutSec 5
  Write-Output ("Server OK: PID={0}, StatusCode={1}, Length={2}" -f $proc.Id, $resp.StatusCode, ($resp.Content.Length))
} catch {
  Write-Output ("Server started (PID={0}), but verification failed: {1}" -f $proc.Id, $_.Exception.Message)
}

