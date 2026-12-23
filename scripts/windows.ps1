$ErrorActionPreference='Stop'
$env:PATH="$env:USERPROFILE\.cargo\bin;$env:PATH"
$id="com.lifeos.smoke.$([guid]::NewGuid().ToString('N'))"
$env:WEBVIEW2_USER_DATA_FOLDER=Join-Path $env:LOCALAPPDATA "$id\WebView"
$env:VITE_RUNTIME_PROBE=$id
$env:TAURI_CONFIG=(@{identifier=$id;build=@{frontendDist="../dist/runtime"}} | ConvertTo-Json -Compress)
$dirs=@($env:APPDATA,$env:LOCALAPPDATA) | ForEach-Object { Join-Path $_ $id }
foreach($dir in $dirs){if(Test-Path -LiteralPath $dir){throw 'Profile exists'}}
$process=$null
try {
 npm.cmd run build -- --outDir dist/runtime
 if($LASTEXITCODE){throw 'Frontend build failed'}
 cargo build --profile smoke --locked --features custom-protocol --manifest-path src-tauri/Cargo.toml
 if($LASTEXITCODE){throw 'Windows build failed'}
 $exe=(Resolve-Path 'src-tauri\target\smoke\life-organizer.exe').Path
 foreach($pass in 1,2){
 $process=Start-Process -FilePath $exe -WindowStyle Hidden -PassThru
 if(!$process.WaitForExit(120000)){throw 'Runtime timeout'}
 if($process.ExitCode -ne 0){throw "Runtime exit $($process.ExitCode)"}
 $marker=Join-Path $dirs[0] 'probe.ok'
 Get-Content -LiteralPath $marker
 if($pass -eq 1){$firstWrite=(Get-Item -LiteralPath $marker).LastWriteTimeUtc}
 elseif((Get-Item -LiteralPath $marker).LastWriteTimeUtc -le $firstWrite){throw 'Second launch failed'}
 }
} finally {
 if($process -and !$process.HasExited){$process.Kill(); $process.WaitForExit()}
 foreach($root in @($env:APPDATA,$env:LOCALAPPDATA)){
 $dir=Join-Path $root $id
 if((Test-Path -LiteralPath $dir) -and (Resolve-Path -LiteralPath $dir).Path -eq [IO.Path]::Combine($root,$id) -and $id -match '^com\.lifeos\.smoke\.[a-f0-9]{32}$'){
 for($attempt=0; $attempt -lt 20; $attempt++){
 Start-Sleep -Milliseconds 500
 try {Remove-Item -LiteralPath $dir -Recurse -Force; break}
 catch {if($attempt -eq 19){throw}}
 }
 }
 }
}
