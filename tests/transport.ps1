$ErrorActionPreference = 'Stop'
$jar=Get-ChildItem "$env:USERPROFILE\.gradle\caches\modules-2\files-2.1\org.json\json" -Recurse -Filter '*.jar' | Select-Object -First 1
$env:ORBIT_TEST_CP="build\java-test;build\zxing.jar;$($jar.FullName);$env:ANDROID_HOME\platforms\android-32\android.jar"
[void](New-Item -ItemType Directory -Path 'build\java-test' -Force)
& "$env:JAVA_HOME\bin\javac.exe" -encoding UTF-8 -cp $env:ORBIT_TEST_CP -d build\java-test app\src\main\java\com\orbit\companion\Transport.java tests\TransportCheck.java
if ($LASTEXITCODE -ne 0){throw "Compile failed"}
node tests/transport.mjs
if ($LASTEXITCODE -ne 0){throw "Transport failed"}
