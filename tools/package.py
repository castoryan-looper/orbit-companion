"""Offline release packaging. Select files explicitly so credentials and test data stay local."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED
import base64, hashlib, shutil, json
root=Path(__file__).resolve().parent.parent
version=json.loads((root/'package.json').read_text('utf-8'))['version']
dist=root/'dist'
dist.mkdir(exist_ok=True)
assets=root/'app/src/main/assets'
html=(assets/'index.html').read_text('utf-8')
mark=base64.b64encode((assets/'orbit.svg').read_bytes()).decode()
css=(assets/'ui.css').read_text('utf-8')
svg=base64.b64encode((assets/'art.svg').read_bytes()).decode()
css=css.replace('art.svg','data:image/svg+xml;base64,'+svg)
css+='@media (min-width:641px){#app,nav,.composebar{max-width:430px}body{background:#f0f1f4}#app{background:white;box-shadow:0 0 60px #1721380c}#nav{max-width:430px;margin:auto}.sheet{max-width:430px}}'
html=html.replace('<link rel="stylesheet" href="ui.css">','<style>'+css+'</style>')
hashes=[]
for f in ('demo.js','sync.js','marked.js','markdown.js','ui.js'):
    js=(assets/f).read_text('utf-8')
    js=js.replace('src="orbit.svg"','src="data:image/svg+xml;base64,'+mark+'"')
    hashes.append("'sha256-"+base64.b64encode(hashlib.sha256(js.encode()).digest()).decode()+"'")
    html=html.replace('<script src="'+f+'"></script>','<script>'+js+'</script>')
html=html.replace("script-src 'self'","script-src "+' '.join(hashes))
(dist/'Orbit-preview.html').write_bytes(html.encode())
with ZipFile(dist/'Orbit-Windows.zip','w',ZIP_DEFLATED) as z:
    for f in ['Enable-MediaPreview.cmd','tools/enable-media.py','Start-Orbit.cmd','Stop-Orbit.cmd','README.md','PLAN.md','ARCHITECTURE.md','package.json','bridge/server.mjs','bridge/dot.mjs','bridge/identity.ps1','bridge/rpc.mjs','bridge/suggestions.mjs','bridge/delta.mjs','bridge/tasks.mjs','bridge/files.mjs','bridge/media.mjs','bridge/queue.mjs','bridge/desktop.mjs','bridge/dictate.ps1']:
        z.write(root/f,'Orbit/'+f)
    qr=Path(shutil.which('node')).parent/'node_modules/npm/node_modules/qrcode-terminal'
    if (root/'node_modules/qrcode-terminal').exists():
        qr=root/'node_modules/qrcode-terminal'
    assert (qr/'vendor/QRCode/index.js').is_file()
    for f in [qr/'LICENSE',qr/'package.json',*sorted((qr/'vendor/QRCode').glob('*.js'))]:
        z.write(f,'Orbit/node_modules/qrcode-terminal/'+f.relative_to(qr).as_posix())
with ZipFile(dist/'Orbit-source.zip','w',ZIP_DEFLATED) as z:
    for f in ['Enable-MediaPreview.cmd','Start-Orbit.cmd','Stop-Orbit.cmd','README.md','PLAN.md','ARCHITECTURE.md','package.json','build.ps1','Publish-Orbit.ps1','RELEASE.md','.gitignore']:
        z.write(root/f,'Orbit/'+f)
    for directory in ('app/src','bridge','tests','tools'):
        for f in sorted((root/directory).rglob('*')):
            if f.is_file() and '__pycache__' not in f.parts:
                z.write(f,'Orbit/'+f.relative_to(root).as_posix())
with ZipFile(dist/f'Orbit-{version}.apk') as apk:
    assert apk.testzip() is None
    for f in assets.iterdir():
        assert apk.read('assets/'+f.name)==f.read_bytes(), 'Stale APK: '+f.name
    assert {'classes.dex','AndroidManifest.xml','resources.arsc'}<=set(apk.namelist())
for variant in ('ARM64','ARM64-OTA-74a4da8c-3af8b0e7','OnePlus'):
    package=dist/f'Orbit-{version}-{variant}.apk'
    if not package.exists(): continue
    with ZipFile(package) as apk:
        assert apk.testzip() is None
        for f in assets.iterdir():
            assert apk.read('assets/'+f.name)==f.read_bytes()
        assert ('assets/route.txt' in apk.namelist())==(variant=='OnePlus')
        assert {'lib/arm64-v8a/libvosk.so','lib/arm64-v8a/liborbit_edge.so'}<=set(apk.namelist())
        if '-OTA-' in variant:
            assert not {'assets/edge/cn.zip','assets/edge/qwen.gguf'}.intersection(apk.namelist())
            continue
        for name in ('cn.zip','qwen.gguf'):
            with apk.open('assets/edge/'+name) as src,(root/'build'/'edge'/name).open('rb') as ref:
                assert hashlib.file_digest(src,'sha256').digest()==hashlib.file_digest(ref,'sha256').digest()
with (dist/'SHA256SUMS.txt').open('w',encoding='utf-8') as out:
    for f in sorted(dist.glob('Orbit-*')):
        if f.suffix=='.apk' and (not f.name.startswith('Orbit-'+version) or 'OnePlus' in f.name): continue
        if f.suffix not in ('.apk','.zip','.html'): continue
        with f.open("rb") as stream: print(hashlib.file_digest(stream,"sha256").hexdigest(),f.name,file=out)
        print(f.name,f.stat().st_size)
