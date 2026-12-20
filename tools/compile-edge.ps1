$ErrorActionPreference='Stop'
Set-Location (Split-Path $PSScriptRoot)
$sdk=if($env:ANDROID_HOME){$env:ANDROID_HOME}else{"$env:LOCALAPPDATA\Android\Sdk"}
$ndk="$sdk\ndk\26.1.10909125"
$ninja="$sdk\cmake\3.10.2.4988404\bin\ninja.exe"
$edge=(Resolve-Path 'build/edge').Path.Replace('\','/')
$build='build/edge/arm64'
cmake -S app/src/main/cpp -B $build -G Ninja "-DCMAKE_MAKE_PROGRAM=$ninja" "-DCMAKE_TOOLCHAIN_FILE=$ndk/build/cmake/android.toolchain.cmake" "-DEDGE=$edge" "-DANDROID_ABI=arm64-v8a" "-DANDROID_STL=c++_static" "-DANDROID_PLATFORM=android-26" "-DCMAKE_BUILD_TYPE=Release" "-DCMAKE_EXPORT_COMPILE_COMMANDS=ON"
if($LASTEXITCODE){throw 'Configuration failed'}
cmake --build $build --target orbit_edge -j 5
if($LASTEXITCODE){throw 'Native build failed'}
& "$ndk\toolchains\llvm\prebuilt\windows-x86_64\bin\llvm-strip.exe" --strip-unneeded "$build\liborbit_edge.so"
if($LASTEXITCODE){throw 'Strip failed'}
