import {spawn,execFile,execFileSync} from 'node:child_process';
import {createHash,createHmac,createCipheriv,randomBytes,timingSafeEqual} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';

const dir=join(process.env.LOCALAPPDATA,'HomeCamera');
const secret=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
  "$s=Get-Content -LiteralPath (Join-Path $env:LOCALAPPDATA 'HomeCamera\\key.dat') | ConvertTo-SecureString; [Net.NetworkCredential]::new('',$s).Password"
],{windowsHide:true,encoding:'utf8'}).trim();
if (!/^[A-Za-z0-9_-]{24}$/.test(secret)) throw Error('Missing local access key');
const derive=label=>createHash('sha256').update(label+secret).digest();
const videoKey=derive('video:');
const url='wss://bensonperry.com/webcam';
let camera, socket, challenge, lastFrame=0, expires=0, nextChallenge=0, lastPing=0, lastPong=0;
const log=message=>console.log(new Date().toLocaleTimeString(), message);
process.title='Home camera - close to disable';
// Digital zoom: 100 is the camera's full wide view, 400 the tightest crop.
// camzoom.exe sets it through Windows MediaCapture, which works while FFmpeg
// streams. Calls run one at a time; rapid slider changes collapse to the latest.
const zoomFile=join(dir,'zoom.txt');
const clampZoom=value=>Math.min(400,Math.max(100,Math.round(Number(value))||100));
let zoom=100, zoomWanted=null, zoomBusy=false;
try{ zoom=clampZoom(readFileSync(zoomFile,'utf8').trim()); }catch{}
function announceZoom(){ if(socket?.readyState===1) socket.send('zoom:'+zoom); }
function setZoom(value){
  zoomWanted=clampZoom(value);
  if(zoomBusy) return;
  const target=zoomWanted; zoomWanted=null; zoomBusy=true;
  execFile(join(dir,'camzoom.exe'),[String(target)],{windowsHide:true,timeout:15000},(error,stdout)=>{
    zoomBusy=false;
    const applied=parseInt(stdout,10);
    if(error || !(applied>=100 && applied<=400)) log('Zoom '+target+' failed'+(error?': '+(error.message.split('\n')[1]||error.message):''));
    else {
      if(applied!==zoom) log('Zoom '+applied);
      zoom=applied;
      try{ writeFileSync(zoomFile,String(zoom)); }catch{}
    }
    announceZoom();
    if(zoomWanted!==null) setZoom(zoomWanted);
  });
}
function stop(){
  expires=nextChallenge=0; challenge=null;
  if(camera) { camera.kill(); camera=null; log('Camera off'); }
}
function ask(){
  challenge=randomBytes(16).toString('hex');
  socket.send('challenge:'+challenge);
  nextChallenge=Date.now()+5000;
}
function start(){
  if(camera) return;
  log('Authenticated viewer - camera starting');
  lastFrame=Date.now();
  const child=camera=spawn(join(dir,'ffmpeg.exe'),[
    '-nostdin','-hide_banner','-loglevel','error','-f','dshow','-video_size','1280x720','-framerate','30','-rtbufsize','16M','-i','video='+device,
    '-an','-vf','scale=800:-2:flags=fast_bilinear','-fps_mode','passthrough','-c:v','mjpeg','-threads','2','-pix_fmt','yuvj420p','-q:v','7','-flush_packets','1','-f','image2pipe','pipe:1'
  ],{windowsHide:true,stdio:['ignore','pipe','inherit']});
  announceZoom(); setZoom(zoom);
  let bytes=Buffer.alloc(0);
  child.stdout.on('data',chunk=>{
    if(camera!==child) return;
    bytes=Buffer.concat([bytes,chunk]);
    let end;
    while((end=bytes.indexOf(Buffer.from([255,217])))!==-1){
      lastFrame=Date.now();
      const jpeg=bytes.subarray(0,end+2);
      bytes=bytes.subarray(end+2);
      if(Date.now()>=expires || socket.readyState!==1 || socket.bufferedAmount>90000) continue;
      const iv=randomBytes(12);
      const cipher=createCipheriv('aes-256-gcm',videoKey,iv);
      socket.send(Buffer.concat([iv,cipher.update(jpeg),cipher.final(),cipher.getAuthTag()]));
    }
    if(bytes.length>2000000) stop();
  });
  function failed(){
    if(camera!==child) return;
    camera=null;
    if(socket.readyState===1) socket.send('busy');
    stop(); log('Camera unavailable - check other apps');
  }
  child.on('error',failed);
  child.on('exit',failed);
}
const device=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',
  "Get-Content -LiteralPath (Join-Path $env:LOCALAPPDATA 'HomeCamera\\device.txt')"
],{windowsHide:true,encoding:'utf8'}).trim();
if(!device.toLowerCase().includes('vid_1532&pid_0e05')) throw Error('Unexpected camera');
function connect(){
  const ws=socket=new WebSocket(url,['room','host-'+derive('host:').toString('hex')]);
  lastPong=Date.now();
  ws.onopen=()=>{ lastPong=Date.now(); log('Connected - camera off'); };
  ws.onmessage=({data})=>{
    if(ws!==socket) return;
    if(data==='pong') lastPong=Date.now();
    if(data==='hello') ask();
    if(data==='stop') stop();
    // Only while a viewer has proved the key and the camera window is open.
    if(typeof data==='string' && /^zoom:\d{3}$/.test(data) && expires>Date.now()) setZoom(data.slice(5));
    if(challenge && /^proof:[a-f0-9]{64}$/.test(data)){
      const expected=createHmac('sha256',derive('proof:')).update(challenge).digest();
      if(timingSafeEqual(expected,Buffer.from(data.slice(6),'hex'))){
        challenge=null; expires=Date.now()+13000; start();
      }
    }
  };
  ws.onerror=()=>ws.close();
  ws.onclose=e=>{
    stop();
    if(e.code===4000) process.exit(0);
    log('Disconnected - retrying'); setTimeout(connect,5000);
  };
}
setInterval(()=>{
  const now=Date.now();
  if(expires && now>=expires) stop();
  if(now-lastPong>50000) {stop();socket.close();return;}
  if(socket.readyState!==1) return;
  // A stalled DirectShow stream can keep its process alive without frames.
  // Release it and require a fresh viewer proof before reopening the camera.
  if(camera && expires>now && now-lastFrame>8000){
    log('No frames - restarting capture');
    stop(); ask();
  }
  if(now-lastPing>20000){socket.send('ping');lastPing=now;}
  if(nextChallenge && now>=nextChallenge) ask();
},500);
process.on('exit',stop);
console.log('Home camera | Razer Kiyo Pro | close this window to disable access');
setZoom(zoom);
connect();
