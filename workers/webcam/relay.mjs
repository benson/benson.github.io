import pair from './pair.html';
import html from './index.html';

const headers = {
  'Cache-Control':'private, no-store',
  'X-Robots-Tag':'noindex, nofollow, noarchive',
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer',
  'Permissions-Policy':'camera=(), microphone=(), geolocation=()',
  'Content-Type':'text/html; charset=utf-8',
  'Cross-Origin-Resource-Policy':'same-origin'
};

export default {
  async fetch(req,env) {
    const url = new URL(req.url);
    const phone=url.pathname==='/webcam/iphone';
    const pairing=url.pathname==='/webcam/pair';
    if (url.origin !== 'https://bensonperry.com' || !['/webcam','/webcam/','/webcam/iphone','/webcam/pair'].includes(url.pathname) || !['GET','HEAD'].includes(req.method))
      return new Response(null,{status:404});
    if (req.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      const nonce = crypto.randomUUID();
      return new Response(req.method==='HEAD'?null:(pairing?pair:html).replaceAll('NONCE',nonce),{headers:{...headers,
        'Permissions-Policy':(pairing?'camera=(self)':'camera=()')+', microphone=(), geolocation=()',
        'Content-Security-Policy':"default-src 'none'; connect-src wss://bensonperry.com/webcam wss://bensonperry.com/webcam/iphone; media-src blob:; img-src blob:; frame-ancestors 'none'; form-action 'none'; base-uri 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'"
      }});
    }
    const proto = req.headers.get('Sec-WebSocket-Protocol') || '';
    const origin = req.headers.get('Origin');
    if (!/^room, *(host|view)-[a-f0-9]{64}$/.test(proto) || (origin && origin !== url.origin))
      return new Response(null,{status:403});
    const role = proto.includes('host-') ? 'host':'view';
    if(pairing || req.method!=='GET') return new Response(null,{status:403});
    const expected = role === 'host' ? (phone?env.PHONE_HASH:env.HOST_HASH) : env.VIEW_HASH;
    const hash = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(proto.slice(-64)));
    if (!expected || new Uint8Array(hash).toHex() !== expected) return new Response(null,{status:403});
    const forward = new Request(req);
    forward.headers.set('X-Role',role);
    forward.headers.set('Sec-WebSocket-Protocol','room');
    return env.ROOM.get(env.ROOM.idFromName(phone?'iphone':'home')).fetch(forward);
  }
};

export class Room {
  constructor(ctx) { this.ctx = ctx; }
  sockets(tag) { return this.ctx.getWebSockets(tag).filter(s=>s.readyState===1); }
  async fetch(req) {
    const role = req.headers.get('X-Role');
    const old = this.sockets(role);
    if (role==='view' && old.length>=4) return new Response(null,{status:429});
    if (role==='host') for (const s of old) s.close(4000,'replaced');
    const [client,server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server,[role]);
    if (role==='view') {
      const hosts=this.sockets('host');
      if (!hosts.length) server.send('offline');
      for(const s of hosts) s.send('hello');
    } else if(this.sockets('view').length) server.send('hello');
    return new Response(null,{status:101,webSocket:client,headers:{'Sec-WebSocket-Protocol':'room'}});
  }
  webSocketMessage(s,data) {
    const host=this.ctx.getTags(s).includes('host');
    if(data==='ping') { s.send('pong'); return; }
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
