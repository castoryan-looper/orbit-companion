"""Publish a clean, locally signed release without uploading the signing key."""
import hashlib, json, os, re, subprocess, zipfile, time
from pathlib import Path
from urllib.parse import quote
import requests

root=Path(__file__).resolve().parents[1]
os.chdir(root)
repo='castoryan-looper/orbit-companion'
origin='https://github.com/'+repo+'.git'
base='https://api.github.com/repos/'+repo
signer='a44602548d5ab077ec014d84147f830cf92295183c8e1ef007f977f2e344e75b'
version=json.loads(Path('package.json').read_text('utf8'))['version']
tag='v'+version
notes=Path('RELEASE.md').read_text('utf8')
env=dict(os.environ,GIT_TERMINAL_PROMPT='0')

def require(ok,reason):
    if not ok: raise SystemExit(reason)

def git(*args):
    return subprocess.check_output(['git',*args],env=env,text=True,encoding='utf8').strip()

def digest(f):
    with f.open('rb') as stream: return 'sha256:'+hashlib.file_digest(stream,'sha256').hexdigest()

def assets():
    require(re.fullmatch(r'\d+\.\d+\.\d+',version) and version in notes,'Check version and release notes')
    require('android:versionName="'+version+'"' in Path('app/src/main/AndroidManifest.xml').read_text('utf8'),'Version mismatch')
    dist=Path('dist')
    apks=[dist/('Orbit-'+version+suffix+'.apk') for suffix in ('','-ARM64-OTA-74a4da8c-3af8b0e7','-ARM64')]
    sdk=Path(os.environ.get('ANDROID_HOME') or os.environ.get('ANDROID_SDK_ROOT') or Path(os.environ['LOCALAPPDATA'])/'Android/Sdk')
    for apk in apks:
        verify=subprocess.check_output([Path(os.environ['JAVA_HOME'])/'bin/java.exe','-jar',sdk/'build-tools/32.0.0/lib/apksigner.jar','verify','--print-certs',apk])
        require(signer.encode() in verify,'Unexpected release signer')
        with zipfile.ZipFile(apk) as z:
            require(not {'assets/route.txt','assets/edge/fixture.pcm'}.intersection(z.namelist()),'Private artifact')
            for source in Path('app/src/main/assets').iterdir():
                require(z.read('assets/'+source.name)==source.read_bytes(),'Stale APK assets')
    pc=dist/'Orbit-Windows.zip'
    with zipfile.ZipFile(pc) as z:
        for name in z.namelist():
            require(name.startswith('Orbit/') and not re.search(r'(route\.txt|\.keystore|\.pfx|device\.sha256|\.local|\.log|tailscale\.json|control\.json)$',name,re.I),'Private Windows file')
        for source in Path('bridge').iterdir():
            if source.is_file(): require(z.read('Orbit/'+source.as_posix())==source.read_bytes(),'Stale Windows package')
    files=[pc,*apks]
    sums=dist/'SHA256SUMS-public.txt'
    sums.write_text(''.join(digest(f)[7:]+'  '+f.name+'\n' for f in files),encoding='ascii')
    return files+[sums]

def credential():
    if env.get('GH_TOKEN'):return env['GH_TOKEN']
    p=subprocess.run(['git','credential','fill'],input='protocol=https\nhost=github.com\n\n',env=env,capture_output=True,text=True,check=True)
    return dict(line.split('=',1) for line in p.stdout.splitlines() if '=' in line)['password']

def main():
    files=assets()
    require(not git('status','--porcelain'),'Dirty worktree')
    require(git('remote','get-url','--push','origin')==origin,'Unexpected origin')
    head=git('rev-parse','HEAD')
    token=credential()
    def api(method,path,**kwargs):
        url=base+path if path.startswith('/') else path
        require(url.startswith((base+'/', 'https://uploads.github.com/repos/'+repo+'/releases/')),'Unexpected destination')
        headers={'Authorization':'Bearer '+token,'Accept':'application/vnd.github+json','User-Agent':'Orbit-release'}
        if 'data' in kwargs: headers['Content-Type']='application/octet-stream'
        res=requests.request(method,url,headers=headers,timeout=(900,900) if "data" in kwargs else (20,60),allow_redirects=False,**kwargs)
        require(res.status_code in (200,201),f'GitHub {method} {path.split("?")[0]} HTTP {res.status_code}')
        return res.json()
    releases=api('GET','/releases?per_page=100')
    existing=next((r for r in releases if r['tag_name']==tag),None)
    if existing and not existing['draft']:
        require(git('rev-list','-n','1',tag)==head,'Published tag points to different commit')
        print('Already published',existing['html_url']);return
    if not git('tag','--list',tag):git('tag','-a',tag,'-m','Orbit '+tag)
    require(git('rev-list','-n','1',tag)==head,'Tag conflict')
    git('push','--atomic','origin','HEAD:refs/heads/main','refs/tags/'+tag)
    data=dict(tag_name=tag,target_commitish=head,name='Orbit '+tag,body=notes,draft=True,prerelease=False)
    release=existing or api('POST','/releases',json=data)
    path='/releases/'+str(release['id'])
    require(release['draft'] and release['target_commitish'] in (head,'main'),'Wrong release draft')
    expected={f.name:digest(f) for f in files}
    def verified(a):
        return a.get('state')=='uploaded' and a.get('digest')==expected.get(a['name']) and a['name'] in expected
    for f in files:
        print('Checking',f.name,f.stat().st_size,flush=True)
        for attempt in range(3):
            prior=next((a for a in api('GET',path+'/assets') if a['name']==f.name),None)
            if prior:
                require(verified(prior),'Draft asset conflict: '+f.name);break
            try:
                with f.open('rb') as body:
                    asset=api('POST','https://uploads.github.com/repos/'+repo+path+'/assets?name='+quote(f.name),data=body)
                require(verified(asset),'Upload digest mismatch');break
            except requests.RequestException as error:
                print('Network error',type(error).__name__,flush=True)
                if attempt==2:raise
                time.sleep(3)
    published=api('GET',path+'/assets')
    require(len(published)==len(files) and all(map(verified,published)),'Unexpected or missing assets')
    data.update(draft=False,make_latest='true')
    print('Published',api('PATCH',path,json=data)['html_url'],flush=True)

if __name__=='__main__':main()
