// News Radar desktop shell. The same file runs from desktop\ (development, `electron desktop`)
// and from DesktopApp\resources\app\ (packaged EXE); tests/desktop.test.mjs keeps both copies identical.
const {app,BrowserWindow,shell,dialog,session,Tray,Menu,nativeImage}=require('electron');
const path=require('node:path');const fs=require('node:fs');const {spawn}=require('node:child_process');

// Packaged: <root>\DesktopApp\News Radar.exe. Development: <root>\desktop\main.cjs.
const root=process.env.NR_ROOT?path.resolve(process.env.NR_ROOT):app.isPackaged?path.resolve(path.dirname(process.execPath),'..'):path.resolve(__dirname,'..');
const port=/^\d{4,5}$/.test(process.env.NR_PORT||'')?process.env.NR_PORT:'47835';
const origin=`http://127.0.0.1:${port}`;
const dataDir=path.join(root,'data');
fs.mkdirSync(path.join(dataDir,'desktop-profile'),{recursive:true});
const appId='NewsRadar.Desktop';
// Rendering quality: GPU rasterization for the animated background and effects.
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.setName('News Radar');app.setAppUserModelId(appId);app.setPath('userData',path.join(dataDir,'desktop-profile'));

const secure={nodeIntegration:false,contextIsolation:true,sandbox:true};
function local(url){try{return new URL(url).origin===origin;}catch{return false;}}
// Electron has no popup blocker: a script (e.g. in a third-party chart iframe) could spam the default browser.
// External links open only from a focused app window, at most one per second.
let lastExternal=0;
function openExternal(url,contents){
  if(!/^https?:\/\//i.test(url))return;
  const owner=contents&&BrowserWindow.fromWebContents(contents);
  if(owner&&!owner.isFocused())return;
  const now=Date.now();if(now-lastExternal<1000)return;lastExternal=now;
  void shell.openExternal(url);
}
function guard(contents){
  // App pages open as Electron windows; http(s) source links go to the default browser.
  contents.setWindowOpenHandler(({url})=>{
    if(local(url))return{action:'allow',overrideBrowserWindowOptions:{autoHideMenuBar:true,alwaysOnTop:new URL(url).pathname==='/charts',backgroundColor:'#1d1915',webPreferences:secure}};
    openExternal(url,contents);return{action:'deny'};
  });
  // A notification click sets this hash: bring that window back, even from the tray.
  contents.on('did-navigate-in-page',(_event,url)=>{if(url.endsWith('#open-from-notification')){const w=BrowserWindow.fromWebContents(contents);if(w){if(w.isMinimized())w.restore();w.show();w.focus();}}});
  contents.on('will-navigate',(event,url)=>{if(!local(url)){event.preventDefault();openExternal(url,contents);}});
}
function windowFor(url,charts=false){
  const sessions=new URL(url).pathname==='/sessions';
  const win=new BrowserWindow({width:charts?480:sessions?680:1440,height:sessions?940:980,backgroundColor:'#1d1915',autoHideMenuBar:true,alwaysOnTop:charts,webPreferences:secure});
  // The main feed opens across the whole screen; charts and sessions keep their compact sizes.
  if(!charts&&!sessions&&new URL(url).pathname==='/')win.maximize();
  win.setMenu(null);win.loadURL(url);return win;
}
function target(argv){return argv.includes('--charts')?'/charts':argv.includes('--sessions')?'/sessions':'';}
async function healthy(){try{const r=await fetch(origin+'/api/health',{signal:AbortSignal.timeout(1500)});return r.ok&&(await r.json()).app==='personal-news-radar';}catch{return false;}}
async function startCollector(){
  if(await healthy())return;
  const node=path.join(root,'runtime','node.exe'),server=path.join(root,'server.mjs');
  if(!fs.existsSync(node)||!fs.existsSync(server))throw Error(`Не найден сборщик новостей:\n${fs.existsSync(node)?server:node}`);
  // Output goes to data\server*.log so start-up failures are visible instead of silently dropped.
  const out=fs.openSync(path.join(dataDir,'server.log'),'a'),err=fs.openSync(path.join(dataDir,'server-error.log'),'a');
  const child=spawn(node,[server],{cwd:root,windowsHide:true,detached:true,stdio:['ignore',out,err]});
  fs.closeSync(out);fs.closeSync(err); // the child keeps its own handles
  let exited=null;child.on('exit',(code,signal)=>{exited=code??signal;});child.on('error',error=>{exited=error.message;});child.unref();
  for(let i=0;i<80&&exited===null;i++){if(await healthy())return;await new Promise(r=>setTimeout(r,250));}
  if(await healthy())return;
  throw Error(`Сборщик новостей не запустился${exited!==null?` (код ${exited})`:''}.\nПодробности: ${path.join(dataDir,'server-error.log')}\nВозможно, порт ${port} занят другой программой.`);
}

// Windows shows notifications of a desktop app only when a Start Menu shortcut carries its AppUserModelID.
// Created once for the installed copy; an existing shortcut that points to another existing copy is left alone.
function ensureStartMenuShortcut(){
  if(!app.isPackaged||process.env.NR_PORT||process.platform!=='win32')return;
  const link=path.join(app.getPath('appData'),'Microsoft','Windows','Start Menu','Programs','News Radar.lnk');
  let current=null;try{current=shell.readShortcutLink(link);}catch{}
  if(current&&current.appUserModelId===appId&&fs.existsSync(current.target))return;
  try{shell.writeShortcutLink(link,current?'replace':'create',{target:process.execPath,cwd:root,appUserModelId:appId,description:'News Radar — личный новостной терминал',icon:process.execPath,iconIndex:0});}catch{}
}

// Tray: closing the main window hides it; news collection, sounds and notifications keep working.
let tray=null,mainWindow=null,quitting=false,trayHintShown=false;
function showMain(){
  if(!mainWindow||mainWindow.isDestroyed()){mainWindow=windowFor(origin);attachMain(mainWindow);return;}
  if(mainWindow.isMinimized())mainWindow.restore();mainWindow.show();mainWindow.focus();
}
function attachMain(win){
  win.on('close',event=>{
    if(quitting||!tray)return;
    event.preventDefault();win.hide();
    if(!trayHintShown){trayHintShown=true;tray.displayBalloon({title:'News Radar работает в трее',content:'Сбор новостей и сигналы продолжаются. Открыть или выйти — через значок у часов.',iconType:'info'});}
  });
}
function openPage(page){
  const open=BrowserWindow.getAllWindows().find(w=>{try{return new URL(w.webContents.getURL()).pathname===page;}catch{return false;}});
  if(open){if(open.isMinimized())open.restore();open.show();open.focus();return;}
  windowFor(origin+page,page==='/charts');
}
async function stopCollector(){
  // Same clean shutdown as STOP.cmd: the collector closes its database itself.
  try{const token=fs.readFileSync(path.join(dataDir,'control.token'),'utf8').trim();await fetch(origin+'/api/shutdown',{method:'POST',headers:{'x-control-token':token},signal:AbortSignal.timeout(3000)});}catch{}
}
function createTray(){
  const icon=nativeImage.createFromPath(path.join(__dirname,'tray.png'));
  tray=new Tray(icon.isEmpty()?nativeImage.createEmpty():icon);
  tray.setToolTip('News Radar');
  tray.setContextMenu(Menu.buildFromTemplate([
    {label:'Открыть ленту',click:showMain},
    {label:'Графики',click:()=>openPage('/charts')},
    {label:'Сессии бирж',click:()=>openPage('/sessions')},
    {label:'Календарь',click:()=>openPage('/calendar')},
    {type:'separator'},
    {label:'Закрыть окна (сбор продолжается)',click:()=>{quitting=true;app.quit();}},
    {label:'Выйти и остановить сбор',click:async()=>{quitting=true;await stopCollector();app.quit();}}
  ]));
  tray.on('click',showMain);
}

if(!app.requestSingleInstanceLock()){app.quit();}
else{
  app.on('web-contents-created',(_event,contents)=>guard(contents));
  app.on('second-instance',(_event,argv)=>{
    const page=target(argv);
    // A repeated CHARTS/SESSIONS click focuses the open window instead of stacking copies.
    if(page)openPage(page);else showMain();
  });
  app.on('before-quit',()=>{quitting=true;});
  app.whenReady().then(async()=>{
    // Electron grants every permission by default; allow only what the app uses, and only to its own pages.
    const allowed=new Set(['notifications','fullscreen']);
    const ownPage=(contents,origin_)=>local(origin_||contents?.getURL?.()||'');
    session.defaultSession.setPermissionRequestHandler((contents,permission,callback,details)=>callback(allowed.has(permission)&&ownPage(contents,details?.requestingUrl)));
    session.defaultSession.setPermissionCheckHandler((contents,permission,requestingOrigin)=>allowed.has(permission)&&ownPage(contents,requestingOrigin));
    ensureStartMenuShortcut();
    try{
      await startCollector();createTray();
      const page=target(process.argv);
      if(page)openPage(page);else showMain();
    }catch(e){dialog.showErrorBox('News Radar',e.message);quitting=true;app.quit();}
  });
  // With the tray the main window only hides; this fires when the app is really quitting or has no tray.
  app.on('window-all-closed',()=>{if(quitting||!tray)app.quit();});
}
