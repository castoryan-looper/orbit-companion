param([string]$LiveRelease)
$ErrorActionPreference='Stop'
$jar=Get-ChildItem "$env:USERPROFILE\.gradle\caches\modules-2\files-2.1\org.json\json" -Recurse -Filter '*.jar' | Select-Object -First 1
$cp="build\java-test;$($jar.FullName);$env:ANDROID_HOME\platforms\android-32\android.jar"
[void](New-Item -ItemType Directory -Path 'build\java-test' -Force)
$src='app\src\main\java\com\orbit\companion'
& "$env:JAVA_HOME\bin\javac.exe" -encoding UTF-8 -cp $cp -d build\java-test "$src\Updates.java" "$src\Edge.java" "$src\Voice.java" tests\UpdateCheck.java
if ($LASTEXITCODE -ne 0){throw "Compile failed"}
$extra=@()
if($LiveRelease){$extra+=@($LiveRelease)}
& "$env:JAVA_HOME\bin\java.exe" -cp $cp com.orbit.companion.UpdateCheck @extra
if ($LASTEXITCODE -ne 0){throw "Update test failed"}
