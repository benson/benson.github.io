import {DurableObject} from 'cloudflare:workers';
import pair from './pair.html';
import html from './index.html';
import batteryShortcut from './camera-battery.shortcut';

const headers = {
  'Cache-Control':'private, no-store',
  'X-Robots-Tag':'noindex, nofollow, noarchive',
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer',
  'Permissions-Policy':'camera=(), microphone=(), geolocation=()',
  'Content-Type':'text/html; charset=utf-8',
  'Cross-Origin-Resource-Policy':'same-origin'
};
// Extra cameras (old phones, laptops) are paired from the signed-in viewer.
// Each has a random id and a publishing credential derived in the viewer;
// the registry stores only the hash the relay checks for that camera.
const CAM=/^\/webcam\/cam\/([a-z0-9]{10})$/;
const MAX_CAMERAS=32;
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{...headers,'Content-Type':'application/json'}});
const sha=async value=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))).toHex();
const viewer=async(env,ticket)=>/^[a-f0-9]{64}$/.test(ticket||'') && !!env.VIEW_HASH && await sha(ticket)===env.VIEW_HASH;
// Battery reports from an iOS Shortcut on a camera phone (Safari has no
// Battery API). Authenticated with that camera's publishing token.
const flag=v=>v===true||v===1||/^(true|yes|1)$/i.test(String(v??''));
async function battery(req,env){
  if(req.method!=='POST') return new Response(null,{status:405});
  let body; try{body=await req.json()}catch{return json({error:'bad request'},400)}
  const camera=String(body?.camera??''),token=String(body?.token??''),level=Math.round(Number(body?.level));
  if(!/^(iphone|[a-z0-9]{10})$/.test(camera) || !/^[a-f0-9]{64}$/.test(token) || !(level>=0 && level<=100)) return json({error:'bad request'},400);
  const registry=env.REGISTRY.get(env.REGISTRY.idFromName('cameras'));
  if(camera==='iphone' && await registry.legacyRetired()) return new Response(null,{status:403});
  const expected=camera==='iphone' ? env.PHONE_HASH : await env.REGISTRY.get(env.REGISTRY.idFromName('cameras')).hashFor(camera);
  if(!expected || await sha(token)!==expected) return new Response(null,{status:403});
  await env.ROOM.get(env.ROOM.idFromName(camera==='iphone'?'iphone':'cam:'+camera)).fetch(new Request('https://room/battery',{method:'POST',
    headers:{'X-Role':'battery'},body:JSON.stringify({level,charging:flag(body.charging)})}));
  return json({ok:true,level});
}
async function cameras(req,env,url){
  const origin=req.headers.get('Origin');
  if(origin && origin!==url.origin) return new Response(null,{status:403});
  if(!await viewer(env,req.headers.get('X-View-Ticket'))) return new Response(null,{status:403});
  const registry=env.REGISTRY.get(env.REGISTRY.idFromName('cameras'));
  if(req.method==='GET') return json({cameras:await registry.list(),iphone:!await registry.legacyRetired()});
  if(req.method==='POST'){
    if(!origin) return new Response(null,{status:403});
    let body; try{body=await req.json()}catch{return json({error:'bad request'},400)}
    const name=typeof body?.name==='string'?body.name.replace(/[^\p{L}\p{N} ._'-]/gu,'').trim().slice(0,32):'';
    if(!/^[a-z0-9]{10}$/.test(body?.id||'') || !/^[a-f0-9]{64}$/.test(body?.hash||'') || !name) return json({error:'bad request'},400);
    const added=await registry.add(body.id,name,body.hash,MAX_CAMERAS);
    return added ? json({id:body.id,name}) : json({error:'too many cameras'},409);
  }
  if(req.method==='DELETE'){
    if(!origin) return new Response(null,{status:403});
    const id=url.searchParams.get('id')||'';
    if(!/^(iphone|[a-z0-9]{10})$/.test(id)) return json({error:'bad request'},400);
    // The original iphone slot is retired rather than deleted; its hash is a binding.
    if(id==='iphone') await registry.retireLegacy(); else await registry.remove(id);
    // Disconnect the removed camera and anyone watching it.
    await env.ROOM.get(env.ROOM.idFromName(id==='iphone'?'iphone':'cam:'+id)).fetch(new Request('https://room/kick',{headers:{'X-Role':'kick'}}));
    return json({ok:true});
  }
  return new Response(null,{status:405});
}

export default {
  async fetch(req,env) {
    const url = new URL(req.url);
    const phone=url.pathname==='/webcam/iphone';
    const pairing=url.pathname==='/webcam/pair';
    const cam=CAM.exec(url.pathname)?.[1];
    if (url.origin !== 'https://bensonperry.com') return new Response(null,{status:404});
    if (url.pathname==='/webcam/cameras') return cameras(req,env,url);
    if (url.pathname==='/webcam/battery') return battery(req,env);
    // Signed iOS Shortcut that posts battery reports. It holds no secret:
    // the camera id and token are asked for when it's added.
    if (url.pathname==='/webcam/camera-battery.shortcut' && ['GET','HEAD'].includes(req.method))
      return new Response(req.method==='HEAD'?null:batteryShortcut,{headers:{'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff',
        'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="camera battery.shortcut"'}});
    if ((!cam && !['/webcam','/webcam/','/webcam/iphone','/webcam/pair'].includes(url.pathname)) || !['GET','HEAD'].includes(req.method))
      return new Response(null,{status:404});
    if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      if (cam) return new Response(null,{status:404});
      const nonce = crypto.randomUUID();
      return new Response(req.method==='HEAD'?null:(pairing?pair:html).replaceAll('NONCE',nonce),{headers:{...headers,
        'Permissions-Policy':(pairing?'camera=(self)':'camera=()')+', microphone=(), geolocation=()',
        'Content-Security-Policy':"default-src 'none'; connect-src wss://bensonperry.com/webcam wss://bensonperry.com/webcam/iphone wss://bensonperry.com/webcam/cam/ https://bensonperry.com/webcam/cameras; media-src blob:; img-src blob:; frame-ancestors 'none'; form-action 'none'; base-uri 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'"
      }});
    }
    const proto = req.headers.get('Sec-WebSocket-Protocol') || '';
    const origin = req.headers.get('Origin');
    if (!/^room, *(host|view)-[a-f0-9]{64}$/.test(proto) || (origin && origin !== url.origin))
      return new Response(null,{status:403});
    const role = proto.includes('host-') ? 'host':'view';
    if(pairing || req.method!=='GET') return new Response(null,{status:403});
    const registry = env.REGISTRY.get(env.REGISTRY.idFromName('cameras'));
    if (role === 'host' && phone && await registry.legacyRetired()) return new Response(null,{status:403});
    const expected = role === 'host'
      ? (cam ? await registry.hashFor(cam) : phone ? env.PHONE_HASH : env.HOST_HASH)
      : env.VIEW_HASH;
    if (!expected || await sha(proto.slice(-64)) !== expected) return new Response(null,{status:403});
    const forward = new Request(req);
    forward.headers.set('X-Role',role);
    forward.headers.set('Sec-WebSocket-Protocol','room');
    return env.ROOM.get(env.ROOM.idFromName(cam?'cam:'+cam:phone?'iphone':'home')).fetch(forward);
  }
};

export class Room {
  constructor(ctx) { this.ctx = ctx; }
  sockets(tag) { return this.ctx.getWebSockets(tag).filter(s=>s.readyState===1); }
  async fetch(req) {
    const role = req.headers.get('X-Role');
    if (role==='kick') {
      for (const s of this.ctx.getWebSockets('host')) s.close(4001,'removed');
      for (const s of this.ctx.getWebSockets('view')) s.send('removed');
      return new Response(null,{status:204});
    }
    if (role==='battery') {
      const {level,charging}=await req.json();
      await this.battery(level,charging);
      return new Response(null,{status:204});
    }
    const old = this.sockets(role);
    if (role==='view' && old.length>=4) return new Response(null,{status:429});
    if (role==='host') for (const s of old) s.close(4000,'replaced');
    const [client,server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server,[role]);
    if (role==='view') {
      const hosts=this.sockets('host');
      if (!hosts.length) server.send('offline');
      for(const s of hosts) s.send('hello');
      const last=await this.ctx.storage.get('battery');
      if (last) server.send(`battery:${last.level}:${last.charging?1:0}:${last.at}`);
    } else if(this.sockets('view').length) server.send('hello');
    return new Response(null,{status:101,webSocket:client,headers:{'Sec-WebSocket-Protocol':'room'}});
  }
  async battery(level,charging) {
    const at=Date.now();
    await this.ctx.storage.put('battery',{level,charging,at});
    for(const dest of this.sockets('view')) dest.send(`battery:${level}:${charging?1:0}:${at}`);
  }
  async webSocketMessage(s,data) {
    const host=this.ctx.getTags(s).includes('host');
    if(data==='ping') { s.send('pong'); return; }
    const report=host && typeof data==='string' && /^battery:(\d{1,3}):([01])$/.exec(data);
    if(report) { if(+report[1]<=100) await this.battery(+report[1],report[2]==='1'); return; }
    if(host ? (typeof data==='string' ? !/^(busy|challenge:[0-9a-f]{32}|zoom:(1\d\d|[23]\d\d|400))$/.test(data) : data.byteLength>1000000)
            : typeof data!=='string' || !/^(proof:[0-9a-f]{64}|zoom:(1\d\d|[23]\d\d|400))$/.test(data)) {
      s.close(1008,'invalid'); return;
    }
    for(const dest of this.sockets(host?'view':'host')) dest.send(data);
  }
  webSocketClose(s) {
    const host=this.ctx.getTags(s).includes('host');
    if(this.sockets(host?'host':'view').some(other=>other!==s)) return;
    for(const dest of this.sockets(host?'view':'host')) dest.send(host?'offline':'stop');
  }
  webSocketError(s) { this.webSocketClose(s); }
}

export class Registry extends DurableObject {
  async list() {
    const all=await this.ctx.storage.list({prefix:'cam:'});
    return [...all.values()].map(({id,name,added})=>({id,name,added})).sort((a,b)=>a.added-b.added);
  }
  async add(id,name,hash,max) {
    const existing=await this.ctx.storage.get('cam:'+id);
    if(!existing && (await this.ctx.storage.list({prefix:'cam:'})).size>=max) return false;
    await this.ctx.storage.put('cam:'+id,{id,name,hash,added:existing?.added??Date.now()});
    return true;
  }
  async remove(id) { await this.ctx.storage.delete('cam:'+id); }
  async retireLegacy() { await this.ctx.storage.put('legacy-iphone-retired',true); }
  async legacyRetired() { return (await this.ctx.storage.get('legacy-iphone-retired'))===true; }
  async hashFor(id) { return (await this.ctx.storage.get('cam:'+id))?.hash ?? null; }
}
