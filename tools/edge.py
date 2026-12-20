"""Fetch pinned public artifacts or add the ARM64 runtime to an unsigned APK."""
from pathlib import Path
import hashlib, shutil, sys, urllib.request, zipfile

base=Path(__file__).resolve().parents[1]
root=base/'build/edge'
root.mkdir(parents=True,exist_ok=True)
sources={
 'llama.zip':('78bee9ab43f1c25ee1b033df9b34ae96d17bd3bdd4c240467b37d18341ed3357','https://codeload.github.com/ggml-org/llama.cpp/zip/refs/tags/b5278'),
 'vosk.aar':('e3b82bb877753569f5e5f007807e4bc6165c34ba04e772d1df93552af0d27ffa','https://repo.maven.apache.org/maven2/com/alphacephei/vosk-android/0.3.47/vosk-android-0.3.47.aar'),
 'cn.zip':('3af8b0e7e0f835ae9d414ce5df580237a3cfb08d586c9fbbb0f7ff29ad5b14ba','https://alphacephei.com/vosk/models/vosk-model-small-cn-0.22.zip'),
 'qwen.gguf':('74a4da8c9fdbcd15bd1f6d01d621410d31c6fc00986f5eb687824e7b93d7a9db','https://modelscope.cn/models/Qwen/Qwen2.5-0.5B-Instruct-GGUF/resolve/master/qwen2.5-0.5b-instruct-q4_k_m.gguf'),
 'LICENSE-APACHE.txt':('cfc7749b96f63bd31c3c42b5c471bf756814053e847c10f3eb003417bc523d30','https://www.apache.org/licenses/LICENSE-2.0.txt')
}
def verify(name,download=False):
    checksum,url=sources[name]
    f=root/name
    if not f.exists() and download:
        with urllib.request.urlopen(url,timeout=180) as response, f.with_suffix('.partial').open('wb') as stream:
            shutil.copyfileobj(response,stream)
        f.with_suffix('.partial').replace(f)
    with f.open('rb') as stream:
        if hashlib.file_digest(stream,'sha256').hexdigest()!=checksum: raise ValueError('Unexpected checksum for '+name)
    return f
if sys.argv[1]=='prepare':
    for name in sources: verify(name,True)
    with zipfile.ZipFile(root/'llama.zip') as z:
        if not all((root/f).resolve().is_relative_to(root) for f in z.namelist()): raise ValueError('Invalid path')
        z.extractall(root)
    with zipfile.ZipFile(root/'vosk.aar') as z: z.extract('jni/arm64-v8a/libvosk.so',root)
elif sys.argv[1]=='pack':
    with zipfile.ZipFile(sys.argv[2],'a') as apk:
        with zipfile.ZipFile(verify('vosk.aar')) as vosk:
            apk.writestr('lib/arm64-v8a/libvosk.so',vosk.read('jni/arm64-v8a/libvosk.so'),zipfile.ZIP_DEFLATED)
        apk.write(root/'arm64/liborbit_edge.so','lib/arm64-v8a/liborbit_edge.so',zipfile.ZIP_DEFLATED)
        compact='compact' in sys.argv[3:]
        for name in (['LICENSE-APACHE.txt'] if compact else ['qwen.gguf','cn.zip','LICENSE-APACHE.txt']):
            apk.write(verify(name),'assets/edge/'+name,zipfile.ZIP_STORED)
        apk.write(root/'llama.cpp-b5278/LICENSE','assets/edge/LICENSE-llama.cpp')
        apk.writestr('assets/edge/NOTICE.txt','Qwen2.5-0.5B-Instruct-GGUF Q4_K_M (Qwen Team), Vosk Android 0.3.47 and vosk-model-small-cn-0.22 (Alpha Cephei): Apache 2.0. llama.cpp b5278: MIT. See included licenses.')
