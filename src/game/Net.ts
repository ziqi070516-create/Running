import mqtt, { type MqttClient } from 'mqtt';
import Peer, { type DataConnection } from 'peerjs';

export type NetMessage =
  | { type: 'hello'; name: string; character?: string; cosmetic?: string }
  // weapon/aim/fire: held-weapon display on the remote cat. Optional so
  // older builds (no fields) still parse; receivers default to rifle.
  // reload: 0..1 reload progress, -1/absent = not reloading.
  // swing: monotonic knife-swing counter; receivers animate on increase.
  // swingT: 0..1 swing phase so the peer aligns mid-slash despite latency.
  | { type: 'state'; x: number; y: number; z: number; yaw: number; level: number; elapsed: number; raceId?: number; countdown?: number; events?: string[]; weapon?: string; aim?: boolean; fire?: boolean; reload?: number; swing?: number; swingT?: number; daily?: string; item?: ItemSnapshot;
      // Item-use animation: monotonic counter + 0..1 phase + kind, so
      // the peer cat plays the throw/activate pose aligned to sender.
      itemUse?: number; itemUseT?: number; itemUseKind?: string }
  // daily: host's daily-challenge date key; guest recomputes the same
  // seeded variant locally. Absent = normal race (older builds too).
  // items: host's item-battle setting governs the race.
  | { type: 'start'; level: number; raceId?: number; msUntilStart?: number; daily?: string; items?: boolean }
  // Item battle, host-authoritative: guest sends 'req' (box pickup /
  // charge full) and 'use'; host rolls grants, confirms uses and
  // rebroadcasts. Every message carries a unique id, receivers dedup
  // (MQTT + PeerJS dual transport delivers twice). 'hit' = banana
  // stepped on (slip/shield), 'blocked' = shield ate a push.
  // The host state.item snapshot (held/fx/boxes/bananas) reconciles
  // reconnects and late joiners.
  | { type: 'item'; raceId: number; id: string;
      action: 'req' | 'grant' | 'deny' | 'use' | 'hit' | 'blocked' | 'box';
      item?: string; via?: 'box' | 'charge'; boxId?: string;
      to?: 'host' | 'guest'; from?: 'host' | 'guest';
      x?: number; y?: number; z?: number;
      result?: 'slip' | 'shield' }
  | { type: 'finish'; time: number; msUntilEnd?: number }
  | { type: 'level'; level: number; daily?: string; items?: boolean }
  | { type: 'push'; dx: number; dz: number; power: number }
  // Target-event sync: guest sends as a request, host applies and
  // rebroadcasts as the authoritative confirmation. Idempotent by
  // eventId; the host's state.events snapshot reconciles late joiners
  // and reconnects.
  | { type: 'event'; raceId: number; eventId: string }
  | { type: 'bye' };

/** Item-battle snapshot riding the state packet. fx = remaining
 *  seconds per active effect; boxes/bananas are host-authoritative
 *  (taken box ids / live banana peels) for reconnect reconcile. */
export interface ItemSnapshot {
  held: string | null;
  charge: number;
  fx: { shield: number; magnet: number; clone: number; smoke: number; grapple: boolean };
  boxes?: string[];
  bananas?: Array<{ id: string; x: number; y: number; z: number; owner: 'host' | 'guest' }>;
}

export type NetStatus = 'idle' | 'waiting' | 'connecting' | 'connected' | 'error';

// Public MQTT broker over secure WebSocket: no server of our own needed,
// works through NATs/firewalls that block direct WebRTC.
const BROKERS = [
  'wss://mqtt.eclipseprojects.io:443/mqtt',
  'wss://broker.emqx.io:8084/mqtt',
  'wss://broker.hivemq.com:8884/mqtt',
];

function randomCode(): string {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

/** 2-player race connection over a public MQTT broker, room-code based. */
export class Net {
  public status: NetStatus = 'idle';
  public isHost = false;
  public roomCode = '';
  public peerName = '';
  public myCharacter = 'zaizai';
  public peerCharacter = 'kiki';
  public myCosmetic = 'none';
  public peerCosmetic = 'none';

  public onStatus: (status: NetStatus, detail: string) => void = () => {};
  public onMessage: (msg: NetMessage) => void = () => {};
  public onConnected: () => void = () => {};

  private client: MqttClient | null = null;
  private peer: Peer | null = null;
  private peerConn: DataConnection | null = null;
  private myName = '奶龙';
  private peerSeen = false;
  private helloTimer: ReturnType<typeof setInterval> | null = null;

  public get connected(): boolean {
    return this.peerSeen &&
      ((this.client !== null && this.client.connected) ||
       (this.peerConn !== null && this.peerConn.open));
  }

  private topic(who: 'host' | 'guest'): string {
    return `neon-parkour-race/${this.roomCode}/${who}`;
  }

  public createRoom(name: string): void {
    this.destroy();
    this.isHost = true;
    this.myName = name;
    this.roomCode = randomCode();
    this.setStatus('waiting', `房间码 ${this.roomCode}，等待朋友加入…`);
    this.connect(0);
    this.connectPeer();
  }

  public joinRoom(code: string, name: string): void {
    this.destroy();
    this.isHost = false;
    this.myName = name;
    this.roomCode = code.trim().toUpperCase();
    this.setStatus('connecting', '正在连接房间…');
    this.connect(0);
    this.connectPeer();
  }

  private connect(brokerIndex: number): void {
    const url = BROKERS[brokerIndex];
    const client = mqtt.connect(url, {
      clientId: `neon-${Math.random().toString(36).slice(2, 10)}`,
      connectTimeout: 8000,
      // Phones drop the socket on network switches / backgrounding; without
      // auto-reconnect a guest silently stops receiving start/push while
      // the host still sees their avatar. Reconnect + resubscribe (the
      // connect handler re-announces hello) keeps the race channel alive.
      reconnectPeriod: 2000,
      clean: true,
    });
    this.client = client;

    client.on('connect', () => {
      const listenTopic = this.topic(this.isHost ? 'guest' : 'host');
      client.subscribe(listenTopic, { qos: 0 });
      // Announce ourselves repeatedly until the peer answers, so join
      // order does not matter.
      const announce = () => this.send({ type: 'hello', name: this.myName, character: this.myCharacter, cosmetic: this.myCosmetic });
      announce();
      this.helloTimer = setInterval(() => {
        if (!this.peerSeen) announce();
      }, 1500);
      if (!this.isHost) this.setStatus('connecting', '已进入房间，等待房主…');
    });

    client.on('message', (_topic, payload) => {
      let msg: NetMessage;
      try {
        msg = JSON.parse(payload.toString()) as NetMessage;
      } catch {
        return;
      }
      this.handleIncoming(msg);
    });

    const failover = setTimeout(() => {
      if (!client.connected && brokerIndex + 1 < BROKERS.length && !this.peerSeen) {
        client.end(true);
        this.connect(brokerIndex + 1);
      }
    }, 7000);
    client.on('connect', () => clearTimeout(failover));
    client.on('error', () => {
      if (brokerIndex + 1 < BROKERS.length && !this.peerSeen) {
        client.end(true);
        this.connect(brokerIndex + 1);
      } else if (!this.peerSeen) {
        this.setStatus('error', '连接服务器失败，换个网络再试试');
      }
    });
  }

  private handleIncoming(msg: NetMessage): void {
    if (msg.type === 'hello') {
      this.peerName = msg.name;
      if (msg.character) this.peerCharacter = msg.character;
      if (msg.cosmetic) this.peerCosmetic = msg.cosmetic;
      if (!this.peerSeen) {
        this.peerSeen = true;
        if (this.helloTimer) { clearInterval(this.helloTimer); this.helloTimer = null; }
        this.setStatus('connected', '已连接！');
        this.send({ type: 'hello', name: this.myName, character: this.myCharacter, cosmetic: this.myCosmetic });
        this.onConnected();
      }
    } else if (msg.type === 'bye') {
      this.peerSeen = false;
      this.setStatus('error', '对方已离开房间');
      return;
    }
    this.onMessage(msg);
  }

  /** WebRTC transport via PeerJS cloud signaling, in parallel with MQTT. */
  private connectPeer(): void {
    try {
      const id = `neon-parkour-${this.roomCode.toLowerCase()}`;
      this.peer = this.isHost ? new Peer(id) : new Peer();
      this.peer.on('error', () => { /* MQTT may still succeed */ });
      const bind = (conn: DataConnection) => {
        this.peerConn = conn;
        conn.on('open', () => {
          this.send({ type: 'hello', name: this.myName, character: this.myCharacter, cosmetic: this.myCosmetic });
        });
        conn.on('data', (data) => this.handleIncoming(data as NetMessage));
        conn.on('close', () => { if (this.peerConn === conn) this.peerConn = null; });
      };
      if (this.isHost) {
        this.peer.on('connection', bind);
      } else {
        this.peer.on('open', () => {
          bind(this.peer!.connect(id, { reliable: true }));
        });
      }
    } catch {
      /* ignore, MQTT fallback */
    }
  }

  public send(msg: NetMessage): void {
    if (this.peerConn && this.peerConn.open) this.peerConn.send(msg);
    if (!this.client || !this.client.connected) return;
    const target = this.topic(this.isHost ? 'host' : 'guest');
    this.client.publish(target, JSON.stringify(msg), { qos: 0 });
  }

  private setStatus(status: NetStatus, detail: string): void {
    this.status = status;
    this.onStatus(status, detail);
  }

  public destroy(): void {
    if (this.helloTimer) clearInterval(this.helloTimer);
    this.helloTimer = null;
    if (this.client) {
      this.send({ type: 'bye' });
      this.client.end(true);
    }
    this.client = null;
    this.peerConn?.close();
    this.peer?.destroy();
    this.peerConn = null;
    this.peer = null;
    this.peerSeen = false;
    this.status = 'idle';
  }
}
