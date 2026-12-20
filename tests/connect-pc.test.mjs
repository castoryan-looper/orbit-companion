import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {routes,firewall,ruleCommand} from '../tools/connect-pc.mjs';
const Self={ID:'pc',OS:'windows',UserID:7,TailscaleIPs:['100.64.1.1']};
const phone={ID:'mobile',OS:'android',UserID:7,TailscaleIPs:['100.64.1.2']};
const expected={computer:'pc',phone:'mobile'};
const state={BackendState:'Running',Self,Peer:{a:phone}};
test('Connect only the requested PC to the requested Android device',()=>{
  assert.deepEqual(routes(state,expected),{host:'100.64.1.1',peer:'100.64.1.2'});
  for(const bad of [{BackendState:'Stopped'},{Self:{...Self,ID:'another'}},{Peer:{}},
    {Peer:{a:{...phone,UserID:55}}},{Peer:{a:{...phone,OS:'windows'}}},{Peer:{a:{...phone,TailscaleIPs:['192.168.10.1']}}}]){
    assert.throws(()=>routes({...state,...bad},expected));
  }
});
test('Only a single Tailscale source/destination pair and port is permitted',()=>{
  const pair=routes(state,expected);
  const line=firewall(pair);
  assert.match(line,/-LocalAddress '100.64.1.1' -RemoteAddress '100.64.1.2' -LocalPort 48731/);
  assert.throws(()=>firewall({...pair,peer:'0.0.0.0'}));
  assert.throws(()=>firewall({...pair,host:"100.64.1.1' "}));
  if(process.platform==='win32'){
    // Parse the two PowerShell commands without executing either.
    const res=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
      '[void][scriptblock]::Create($env:ORBIT_OUTER); [void][scriptblock]::Create($env:ORBIT_INNER); if($Error.Count){exit 1}'],
      {windowsHide:true,env:{...process.env,ORBIT_INNER:line.replaceAll('\n',' '),ORBIT_OUTER:ruleCommand(pair)}});
    assert.equal(res.status,0);
  }
});
