import { spawn } from 'node:child_process';
import { readFile, writeFile, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';

async function dpapi(input,protect) {
  if(process.platform!=='win32')throw new Error('Хранение API-ключа поддерживается в Windows. В другой ОС используйте переменную NR_BENZINGA_TOKEN.');
  const operation=protect?'Protect':'Unprotect';
  const script=`$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $bytes=[Convert]::FromBase64String([Console]::In.ReadToEnd()); $result=[Security.Cryptography.ProtectedData]::${operation}($bytes,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Out.Write([Convert]::ToBase64String($result))`;
  return new Promise((resolve,reject)=>{
    const child=spawn('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{windowsHide:true,stdio:['pipe','pipe','pipe']});
    const chunks=[];let length=0;
    const timer=setTimeout(()=>{child.kill();reject(new Error('Windows не ответила при защите ключа.'));},12000);
    child.stdout.on('data',data=>{length+=data.length;if(length>16384)child.kill();else chunks.push(data);});
    child.stderr.resume();child.stdin.on('error',()=>{});
    child.on('error',()=>{clearTimeout(timer);reject(new Error('Не удалось запустить защиту ключа Windows.'));});
    child.on('close',code=>{clearTimeout(timer);if(code!==0)reject(new Error('Windows не смогла обработать API-ключ.'));else resolve(Buffer.concat(chunks).toString().trim());});
    // The token travels through stdin, never command-line arguments or logs.
    child.stdin.end(input);
  });
}
export class CredentialStore {
  // One encrypted file per service: benzinga-key.dpapi (unchanged), cryptopanic-key.dpapi, finnhub-key.dpapi.
  constructor(dataDir,name='benzinga',envVar=name==='benzinga'?'NR_BENZINGA_TOKEN':''){this.file=join(dataDir,`${name}-key.dpapi`);this.envVar=envVar;}
  get env(){return this.envVar?process.env[this.envVar]:undefined;}
  async read(){
    if(this.env)return this.env.trim();
    let encrypted;try{encrypted=await readFile(this.file,'utf8');}catch(e){if(e.code==='ENOENT')return '';throw new Error('Не удалось прочитать защищённый ключ.');}
    try{return Buffer.from(await dpapi(encrypted,false),'base64').toString('utf8');}catch{throw new Error('Не удалось открыть сохранённый ключ. Введите его заново под вашим пользователем Windows.');}
  }
  async save(token){
    if(this.env)throw new Error(`Ключ задан через ${this.envVar}. Измените переменную и перезапустите сборщик.`);
    if(typeof token!=='string' || !/^[A-Za-z0-9_.-]{8,256}$/.test(token.trim()))throw new Error('Проверьте API-ключ: от 8 до 256 латинских букв, цифр, точек, дефисов или подчёркиваний.');
    const encrypted=await dpapi(Buffer.from(token.trim(),'utf8').toString('base64'),true);
    await writeFile(this.file+'.tmp',encrypted,{mode:0o600});await rename(this.file+'.tmp',this.file);
  }
  async remove(){
    if(this.env)throw new Error(`Ключ задан в ${this.envVar}. Удалите переменную и перезапустите сборщик.`);
    try{await unlink(this.file);}catch(e){if(e.code!=='ENOENT')throw new Error('Не удалось удалить сохранённый ключ.');}
  }
}
