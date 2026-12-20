param([switch]$UseLocalTail,[switch]$Edge,[switch]$DeviceCheck,[switch]$Compact)
if($Compact){$Edge=$true;if($UseLocalTail -or $DeviceCheck){throw 'Compact OTA is public-only'}}
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
$sdk = $env:ANDROID_HOME
if (-not $sdk) { $sdk = $env:ANDROID_SDK_ROOT }
if (-not $sdk) { $sdk = "$env:LOCALAPPDATA\Android\Sdk" }
$bt = Join-Path $sdk 'build-tools\32.0.0'
$android = Join-Path $sdk 'platforms\android-32\android.jar'
$java = Join-Path $env:JAVA_HOME 'bin'
if (-not (Test-Path -LiteralPath $android)) { throw "Android SDK platform 32 is required" }
if (-not (Test-Path -LiteralPath "$java\javac.exe")) { throw "Set JAVA_HOME to a JDK" }
function Invoke-BuildStep([string]$Tool, [string[]]$Options) {
    & $Tool @Options
    if ($LASTEXITCODE -ne 0) { throw "Failed at $Tool" }
}
$base = 'app\src\main'
$out = 'build\apk-' + [Guid]::NewGuid().ToString('N').Substring(0,8)
[void](New-Item -ItemType Directory -Path "$out\classes","$out\gen","$out\dex","dist" -Force)
$zx = 'build\zxing.jar'
if (-not (Test-Path $zx)) {
    Invoke-WebRequest -UseBasicParsing -Uri 'https://repo.maven.apache.org/maven2/com/google/zxing/core/3.5.3/core-3.5.3.jar' -OutFile $zx
}
if ((Get-FileHash $zx).Hash -ne '8D8064C1636FDAEF7189DD9055C7D59950A8940A12F2293956446EC3C109FD82') { throw "ZXing checksum mismatch" }
Invoke-BuildStep "$bt\aapt2.exe" @('compile','--dir',"$base\res",'-o',"$out\res.zip")
$assets="$base\assets"
$manifest="$base\AndroidManifest.xml"
$version=([xml](Get-Content -LiteralPath $manifest -Encoding UTF8 -Raw)).manifest.versionName
if ($version -notmatch '^\d+\.\d+\.\d+$'){throw 'Invalid version'}
if($DeviceCheck){
    $Edge=$true
    $manifest="tests\edge\AndroidManifest.xml"
    $assets="$out\test"
    [void](New-Item -ItemType Directory -Path $assets -Force)
    Copy-Item -LiteralPath build\voice.pcm -Destination $assets
}
if ($UseLocalTail) {
    $dir=Join-Path $env:LOCALAPPDATA 'OrbitCompanion'
    $tail=Get-Content -LiteralPath (Join-Path $dir 'tailscale.json') -Raw | ConvertFrom-Json
    if ($tail.host -notmatch '^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}$'){throw 'Invalid Tailscale IP'}
    $certHash=node --input-type=module -e "import {identity} from './bridge/server.mjs';import {createSecureContext} from 'node:tls';import {createHash} from 'node:crypto';const ctx=createSecureContext({pfx:identity(process.argv[1]),passphrase:''});console.log(createHash('sha256').update(ctx.context.getCertificate()).digest('hex'))" $dir
    if ($LASTEXITCODE -ne 0 -or $certHash -notmatch '^[a-f0-9]{64}$'){throw 'Certificate unavailable'}
    $assets="$out\assets"
    Copy-Item -LiteralPath "$base\assets" -Destination $assets -Recurse
    if($Edge){
        Invoke-BuildStep 'powershell.exe' @('-NoProfile','-NonInteractive','-File','tests\synth-voice.ps1','-Suggestion')
        [void](New-Item -ItemType Directory -Path "$assets\edge" -Force)
        Copy-Item -LiteralPath 'build\suggestion.pcm' -Destination "$assets\edge\fixture.pcm"
    }
    Set-Content -LiteralPath "$assets\route.txt" -Encoding ASCII -Value @($certHash,$tail.host)
}
Invoke-BuildStep "$bt\aapt2.exe" @('link','-o',"$out\raw.apk",'-I',$android,'--manifest',$manifest,'--java',"$out\gen",'-A',$assets,"$out\res.zip")
$sources = @(Get-ChildItem "$base\java","$out\gen" -Recurse -Filter '*.java' | ForEach-Object { $_.FullName })
if($DeviceCheck){
    $sources=@("$base\java\com\orbit\companion\Edge.java","$base\java\com\orbit\companion\Voice.java","$base\java\com\orbit\companion\Vault.java","tests\edge\EdgeCheck.java")
}
Invoke-BuildStep "$java\javac.exe" (@('-encoding','UTF-8','-source','8','-target','8','-bootclasspath',"$android;$bt\core-lambda-stubs.jar",'-classpath',$zx,'-d',"$out\classes") + $sources)
Invoke-BuildStep "$java\jar.exe" @('cf',"$out\code.jar",'-C',"$out\classes",'.')
Invoke-BuildStep "$java\java.exe" @('-classpath',"$bt\lib\d8.jar",'com.android.tools.r8.D8','--release','--lib',$android,'--min-api','26','--output',"$out\dex","$out\code.jar",$zx)
Invoke-BuildStep "$java\jar.exe" @('uf',"$out\raw.apk",'-C',"$out\dex",'classes.dex')
if($Edge){Invoke-BuildStep "python" @('tools/edge.py','pack',"$out\raw.apk",$(if($Compact){'compact'}else{'full'}))}
Invoke-BuildStep "$bt\zipalign.exe" @('-f','4',"$out\raw.apk","$out\aligned.apk")
$key = 'build\orbit-debug.keystore'
if (-not (Test-Path $key)) {
    Invoke-BuildStep "$java\keytool.exe" @('-genkeypair','-keystore',$key,'-storepass','android','-keypass','android','-alias','orbit','-keyalg','RSA','-keysize','2048','-validity','10950','-dname','CN=Orbit Local Test')
}
$apk = if($DeviceCheck){'build\edge-check.apk'}elseif($UseLocalTail){"dist\Orbit-$version-OnePlus.apk"}elseif($Compact){"dist\Orbit-$version-ARM64-OTA-74a4da8c-3af8b0e7.apk"}elseif($Edge){"dist\Orbit-$version-ARM64.apk"}else{"dist\Orbit-$version.apk"}
Invoke-BuildStep "$java\java.exe" @('-jar',"$bt\lib\apksigner.jar",'sign','--ks',$key,'--ks-pass','pass:android','--key-pass','pass:android','--out',$apk,"$out\aligned.apk")
Invoke-BuildStep "$java\java.exe" @('-jar',"$bt\lib\apksigner.jar",'verify','--verbose',$apk)
Invoke-BuildStep "$bt\zipalign.exe" @('-c','4',$apk)
Get-FileHash $apk
