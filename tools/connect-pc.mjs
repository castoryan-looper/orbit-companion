// Portable Windows receiver for an explicitly chosen Tailscale computer and phone.
// The private device file is prepared separately, never part of a public release.
import {readFileSync,existsSync,mkdirSync,writeFileSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFileSync,spawnSync} from 'node:child_process';
import {tailAddress} from '../bridge/server.mjs';
import {codexBin} from '../bridge/rpc.mjs';

export function routes(state,expected){
  const self=state.Self;
  if(state.BackendState!=='Running'||!expected?.computer||!expected.phone||self?.ID!==expected.computer||self.OS!=='windows')
    throw Error('请确认在指定的 Windows 电脑上打开，且已连接 Tailscale。');
  const phone=Object.values(state.Peer||{}).find(p=>p.ID===expected.phone&&p.OS==='android'&&p.UserID===self.UserID);
  const host=self.TailscaleIPs.find(tailAddress),peer=phone?.TailscaleIPs.find(tailAddress);
  if(!host||!peer||host===peer)throw Error('找不到配对手机，请确认两端登录了原来的 Tailscale 网络。');
  return {host,peer};
}
export function firewall({host,peer}){
  if(!tailAddress(host)||!tailAddress(peer)||host===peer)throw Error('无法核对地址');
  const name='Orbit-Tail-'+host+'-'+peer;
  return `$ErrorActionPreference='Stop';
    if(!(Get-NetFirewallRule -Name '${name}' -ErrorAction SilentlyContinue)){
      New-NetFirewallRule -Name '${name}' -DisplayName 'Orbit - paired phone via Tailscale' -Direction Inbound -Protocol TCP -Action Allow -Profile Any -LocalAddress '${host}' -RemoteAddress '${peer}' -LocalPort 48731 -EdgeTraversalPolicy Block | Out-Null
    }`;
}
export function ruleCommand(pair){
  const command=firewall(pair).replaceAll('\n',' ');
  return `$ErrorActionPreference='Stop'; $proc=Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ArgumentList '-NoProfile -NonInteractive -Command "${command.replaceAll("'","''")}"'; $proc.ExitCode`;
}
function main(){
  const root=dirname(dirname(fileURLToPath(import.meta.url)));
  process.chdir(root);
  const ts=join(process.env.ProgramFiles,'Tailscale','tailscale.exe');
  if(!existsSync(ts))throw Error('请在这台电脑上启动 Windows 版 Tailscale。');
  const expected=JSON.parse(readFileSync('devices.local','utf8'));
  const state=JSON.parse(execFileSync(ts,['status','--json'],{encoding:'utf8',windowsHide:true,maxBuffer:8388608}));
  const pair=routes(state,expected);
  const dir=join(process.env.LOCALAPPDATA,'OrbitCompanion'),file=join(dir,'tailscale.json');
  if(existsSync(file)){
    const prev=JSON.parse(readFileSync(file,'utf8'));
    if(prev.host!==pair.host||prev.peer!==pair.peer||prev.lan)throw Error('检测到其他 Orbit 网络配置，未覆盖。');
  }
  if(process.argv.includes('--verify-only')){console.log('Tailscale 设备核对通过');return}
  const check=spawnSync(codexBin(),['--version'],{windowsHide:true,timeout:12000});
  if(check.status!==0)throw Error('请先安装 Codex 并打开客户端，登录后重试。');
  mkdirSync(dir,{recursive:true});
  const shell=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
  const run=script=>execFileSync(shell,['-NoProfile','-NonInteractive','-Command',script],{encoding:'utf8',windowsHide:true});
  const name='Orbit-Tail-'+pair.host+'-'+pair.peer;
  if(!run("if(Get-NetFirewallRule -Name '"+name+"' -ErrorAction SilentlyContinue){'OK'}").includes('OK')){
    console.log('Windows 将请求允许此手机通过 Tailscale 访问本机 TCP 48731。不会开放局域网。');
    if(run(ruleCommand(pair)).trim()!=='0')throw Error('防火墙未配置成功，请确认管理员授权。');
  }
  if(!existsSync(file))writeFileSync(file,JSON.stringify(pair),{flag:'wx'});
  console.log('请在手机 Orbit 0.9 或更高版本的「连接」页扫码添加电脑。');
  const result=spawnSync(process.execPath,['bridge/server.mjs','--address='+pair.host],{stdio:'inherit'});
  process.exitCode=result.status??1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{main()}catch(e){console.error(e.status!==undefined?'请检查 Tailscale、Codex 和管理员授权后重试。':e.message);process.exitCode=1}
}
