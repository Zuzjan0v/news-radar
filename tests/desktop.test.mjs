import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {existsSync} from 'node:fs';
const root=new URL('../',import.meta.url);
test('Packaged Electron entry point is the same file as desktop/main.cjs',async()=>{
  const packaged=new URL('DesktopApp/resources/app/main.cjs',root);
  if(!existsSync(packaged))return; // source-only checkout
  assert.equal(await readFile(packaged,'utf8'),await readFile(new URL('desktop/main.cjs',root),'utf8'),'Copy desktop/main.cjs to DesktopApp/resources/app/main.cjs');
  for(const icon of ['tray.png','tray@2x.png'])assert.deepEqual(await readFile(new URL('DesktopApp/resources/app/'+icon,root)),await readFile(new URL('desktop/'+icon,root)),icon);
});
test('Launchers and the server never start an installed browser',async()=>{
  for(const file of ['launch.ps1','restart.ps1','START.cmd','CHARTS.cmd','SESSIONS.cmd','server.mjs','desktop/main.cjs'])
    assert.doesNotMatch(await readFile(new URL(file,root),'utf8'),/chrome\.exe|msedge|Start-Process\s+["']?https?:/i,file);
});
test('Electron windows keep renderer isolation',async()=>{
  const main=await readFile(new URL('desktop/main.cjs',root),'utf8');
  assert.match(main,/nodeIntegration:false,contextIsolation:true,sandbox:true/);
});
