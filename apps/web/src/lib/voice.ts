import { socket } from './socket';
import { useStore } from '../store/useStore';
import { sounds } from './sounds';

/**
 * Voice manager.
 * - Joins a channel via Socket.IO (`voice:join`).
 * - Captures the microphone with getUserMedia and builds a WebRTC full-mesh:
 *   one RTCPeerConnection + one audio element per remote participant.
 * - Exchanges SDP/ICE through `voice:signal` relayed by the API.
 * - Supports camera and screen-share tracks (renegotiation via negotiationneeded).
 * - When LIVEKIT_URL is configured on the server the SFU token endpoint exists,
 *   but this client uses the mesh transport (works with zero extra services).
 */

interface Peer {
  pc: RTCPeerConnection;
  polite: boolean;
  makingOffer: boolean;
  userId: string;
  stream: MediaStream;
}

const ICE_SERVERS: RTCIceServer[] = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];

class VoiceManager {
  private peers = new Map<string, Peer>();
  private localStream: MediaStream | null = null;
  private cameraStream: MediaStream | null = null;
  private screenStream: MediaStream | null = null;
  private audioEls = new Map<string, HTMLAudioElement>();
  private videoEls = new Map<string, HTMLVideoElement>();
  private analyser: AnalyserNode | null = null;
  private audioCtx: AudioContext | null = null;
  private speakingTimer: number | null = null;
  private wasSpeaking = false;
  private ringTimer: number | null = null;
  channelId: string | null = null;
  private bound = false;

  bind() {
    if (this.bound) return;
    this.bound = true;
    socket.on('voice:signal', async (data: { from: string; channelId: string; data: any }) => {
      if (!this.channelId || data.channelId !== this.channelId) return;
      try {
        await this.handleSignal(data.from, data.data);
      } catch (e) {
        console.warn('[voice] signal error', e);
      }
    });
    socket.on('voice:leave', (data: { channelId: string; userId: string }) => {
      if (data.channelId !== this.channelId) return;
      this.removePeer(data.userId);
    });
    socket.on('voice:moved', (data: { channelId: string; from: string }) => {
      // Server moved us to another channel: renegotiate in the new channel.
      if (this.channelId === data.from) {
        this.channelId = data.channelId;
        useStore.getState().setSelfVoice({ channelId: data.channelId });
        for (const uid of [...this.peers.keys()]) this.removePeer(uid);
        const states = useStore.getState().voiceStates[data.channelId] || [];
        for (const st of states) if (st.userId !== useStore.getState().user?.id) void this.createOfferTo(st.userId);
      }
    });
    socket.on('voice:disconnected', () => {
      this.leave(true);
    });
    socket.on('voice:state:update:self', (data: { serverMute?: boolean; serverDeaf?: boolean; suppress?: boolean }) => {
      useStore.getState().setSelfVoice(data);
      if (typeof data.serverMute === 'boolean') this.applyMute();
    });
  }

  get supported() {
    return typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia);
  }

  async join(channelId: string, opts: { selfMute?: boolean; selfDeaf?: boolean } = {}) {
    this.bind();
    const st = useStore.getState();
    if (this.channelId === channelId) return;
    if (this.channelId) this.leave(true);
    const selfMute = opts.selfMute ?? st.selfVoice.selfMute;
    const selfDeaf = opts.selfDeaf ?? st.selfVoice.selfDeaf;

    // Ask server to join first (checks permissions).
    const ack = await new Promise<any>((resolve) => {
      socket.timeout(6000).emit('voice:join', { channelId, selfMute, selfDeaf }, (err: any, res: any) => {
        if (err) resolve({ error: 'Voice connection timed out' });
        else resolve(res);
      });
    });
    if (ack?.error) {
      st.toast(ack.error, 'error');
      return;
    }

    // Capture microphone (if available). Without a mic we still join as listener.
    try {
      this.localStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
    } catch (e) {
      this.localStream = null;
      st.toast('Microphone unavailable — you joined as a listener.', 'info');
    }

    this.channelId = channelId;
    st.setSelfVoice({ channelId, guildId: ack.guildId ?? null, selfMute, selfDeaf, serverMute: false, serverDeaf: false });
    sounds.join();
    this.startSpeakingDetection();
    this.applyMute();

    // Offer to everyone already in the channel.
    const states = useStore.getState().voiceStates[channelId] || ack.states || [];
    for (const s of states) {
      if (s.userId === st.user?.id) continue;
      // Deterministic initiator avoids glare: only lower user id... but existing members should initiate to us. We initiate to existing ones, they handle politely.
      await this.createOfferTo(s.userId);
    }
  }

  leave(silent = false) {
    const prevChannel = this.channelId;
    if (!prevChannel) {
      useStore.getState().setSelfVoice({ channelId: null, guildId: null });
      return;
    }
    if (socket.connected) socket.emit('voice:leave', { channelId: prevChannel });
    for (const uid of [...this.peers.keys()]) this.removePeer(uid);
    this.localStream?.getTracks().forEach((t) => t.stop());
    this.cameraStream?.getTracks().forEach((t) => t.stop());
    this.screenStream?.getTracks().forEach((t) => t.stop());
    this.localStream = null;
    this.cameraStream = null;
    this.screenStream = null;
    this.channelId = null;
    this.stopSpeakingDetection();
    this.stopRing();
    const st = useStore.getState();
    st.setSelfVoice({ channelId: null, guildId: null, serverMute: false, serverDeaf: false, suppress: false });
    st.setStream(st.user?.id || 'self', null);
    if (!silent) sounds.leave();
    // Let the server remove our state as well
    if (socket.connected) socket.emit('voice:leave', { channelId: prevChannel });
  }

  toggleMute() {
    const st = useStore.getState();
    const selfMute = !st.selfVoice.selfMute;
    st.setSelfVoice({ selfMute });
    if (socket.connected) socket.emit('voice:state', { selfMute });
    this.applyMute();
    if (selfMute) sounds.mute();
    else sounds.unmute();
  }

  toggleDeafen() {
    const st = useStore.getState();
    const selfDeaf = !st.selfVoice.selfDeaf;
    st.setSelfVoice({ selfDeaf });
    if (socket.connected) socket.emit('voice:state', { selfDeaf });
    this.applyMute();
    if (selfDeaf) sounds.deafen();
    else sounds.undeafen();
  }

  private applyMute() {
    const { selfMute, selfDeaf, serverMute, serverDeaf } = useStore.getState().selfVoice;
    const muted = selfMute || Boolean(serverMute) || selfDeaf || Boolean(serverDeaf);
    this.localStream?.getAudioTracks().forEach((t) => (t.enabled = !muted));
    this.cameraStream?.getAudioTracks().forEach((t) => (t.enabled = !muted));
    const deaf = selfDeaf || Boolean(serverDeaf);
    for (const el of this.audioEls.values()) el.muted = deaf;
    for (const el of this.videoEls.values()) el.muted = deaf;
  }

  async toggleCamera() {
    const st = useStore.getState();
    if (this.cameraStream) {
      for (const t of this.cameraStream.getTracks()) {
        t.stop();
        for (const p of this.peers.values()) {
          const sender = p.pc.getSenders().find((s) => s.track === t);
          if (sender) p.pc.removeTrack(sender);
        }
      }
      this.cameraStream = null;
      st.setStream(st.user?.id || 'self', null);
      this.negotiateAll();
      return;
    }
    if (!this.channelId) {
      st.toast('Join a voice channel first.', 'info');
      return;
    }
    try {
      this.cameraStream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 }, audio: false });
      for (const t of this.cameraStream.getVideoTracks()) {
        for (const p of this.peers.values()) p.pc.addTrack(t, this.cameraStream);
      }
      if (socket.connected) socket.emit('voice:state', { selfVideo: true });
      st.setStream(st.user?.id || 'self', { stream: this.cameraStream, camera: true, screen: false });
      this.negotiateAll();
      sounds.stream();
    } catch {
      st.toast('Camera unavailable or permission denied.', 'error');
    }
  }

  async toggleScreenShare() {
    const st = useStore.getState();
    if (this.screenStream) {
      for (const t of this.screenStream.getTracks()) {
        t.stop();
        for (const p of this.peers.values()) {
          const sender = p.pc.getSenders().find((s) => s.track === t);
          if (sender) p.pc.removeTrack(sender);
        }
      }
      this.screenStream = null;
      if (!this.cameraStream) st.setStream(st.user?.id || 'self', null);
      else st.setStream(st.user?.id || 'self', { stream: this.cameraStream, camera: true, screen: false });
      this.negotiateAll();
      return;
    }
    if (!this.channelId) {
      st.toast('Join a voice channel first.', 'info');
      return;
    }
    try {
      const stream = await (navigator.mediaDevices as any).getDisplayMedia({ video: { frameRate: 30 }, audio: false });
      this.screenStream = stream as MediaStream;
      for (const t of this.screenStream.getTracks()) {
        for (const p of this.peers.values()) p.pc.addTrack(t, this.screenStream!);
        t.onended = () => {
          if (this.screenStream) void this.toggleScreenShare();
        };
      }
      if (socket.connected) socket.emit('voice:state', { selfStream: true });
      st.setStream(st.user?.id || 'self', { stream: this.screenStream, camera: false, screen: true });
      this.negotiateAll();
      sounds.stream();
    } catch {
      st.toast('Screen share was cancelled or is not supported.', 'info');
    }
  }

  private localTracks() {
    const tracks: MediaStreamTrack[] = [];
    if (this.localStream) tracks.push(...this.localStream.getAudioTracks());
    if (this.cameraStream) tracks.push(...this.cameraStream.getVideoTracks());
    return tracks;
  }

  private ensurePeer(userId: string): Peer {
    let peer = this.peers.get(userId);
    if (peer) return peer;
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const polite = (useStore.getState().user?.id || '') < userId;
    const stream = new MediaStream();
    peer = { pc, polite, makingOffer: false, userId, stream };
    this.peers.set(userId, peer);

    for (const t of this.localTracks()) pc.addTrack(t, this.localStream || this.cameraStream!);
    // If we have no mic, still ask for audio/video from the peer.
    if (!this.localTracks().length) pc.addTransceiver('audio', { direction: 'recvonly' });
    if (this.cameraStream) pc.addTransceiver('video', { direction: 'recvonly' });

    pc.onicecandidate = (ev) => {
      if (ev.candidate && socket.connected && this.channelId) {
        socket.emit('voice:signal', { to: userId, channelId: this.channelId, data: { type: 'candidate', candidate: ev.candidate.toJSON() } });
      }
    };
    pc.ontrack = (ev) => {
      const [remote] = ev.streams;
      if (remote) {
        for (const t of remote.getTracks()) if (!stream.getTracks().includes(t)) stream.addTrack(t);
      } else {
        stream.addTrack(ev.track);
      }
      this.attachRemoteMedia(userId, peer!.stream, ev.track.kind);
    };
    pc.onnegotiationneeded = async () => {
      try {
        peer!.makingOffer = true;
        await pc.setLocalDescription();
        if (this.channelId && socket.connected) socket.emit('voice:signal', { to: userId, channelId: this.channelId, data: { type: 'description', description: pc.localDescription } });
      } catch (e) {
        console.warn('[voice] negotiation failed', e);
      } finally {
        peer!.makingOffer = false;
      }
    };
    pc.onconnectionstatechange = () => {
      if (['failed', 'closed', 'disconnected'].includes(pc.connectionState)) {
        // keep the peer for 'disconnected' (may reconnect); clean on closed/failed
        if (pc.connectionState === 'failed') this.removePeer(userId);
      }
    };
    return peer;
  }

  private async createOfferTo(userId: string) {
    const peer = this.ensurePeer(userId);
    try {
      const offer = await peer.pc.createOffer();
      await peer.pc.setLocalDescription(offer);
      if (this.channelId && socket.connected) socket.emit('voice:signal', { to: userId, channelId: this.channelId, data: { type: 'description', description: peer.pc.localDescription } });
      useStore.getState().setPresence(userId, useStore.getState().presence[userId] || { status: 'online', customStatus: null, activities: [] });
    } catch (e) {
      console.warn('[voice] createOffer failed', e);
    }
  }

  private async negotiateAll() {
    for (const [uid, p] of this.peers) {
      try {
        await p.pc.setLocalDescription();
        if (this.channelId && socket.connected) socket.emit('voice:signal', { to: uid, channelId: this.channelId, data: { type: 'description', description: p.pc.localDescription } });
      } catch {
        /* ignore */
      }
    }
  }

  private async handleSignal(from: string, data: any) {
    if (!data) return;
    if (data.type === 'description') {
      let peer = this.peers.get(from);
      if (!peer) {
        // Incoming call from someone already in the channel: create peer + offer to them so they receive our audio too.
        peer = this.ensurePeer(from);
      }
      const pc = peer.pc;
      const desc: RTCSessionDescriptionInit = data.description;
      const offerCollision = desc.type === 'offer' && (peer.makingOffer || pc.signalingState !== 'stable');
      const ignore = !peer.polite && offerCollision;
      if (!ignore) {
        await pc.setRemoteDescription(desc);
        if (desc.type === 'offer') {
          await pc.setLocalDescription();
          if (this.channelId && socket.connected) socket.emit('voice:signal', { to: from, channelId: this.channelId, data: { type: 'description', description: pc.localDescription } });
        }
      } else if (peer.polite) {
        // Politeness: rollback and accept the remote offer
        try {
          await pc.setLocalDescription({ type: 'rollback' });
          await pc.setRemoteDescription(desc);
          await pc.setLocalDescription();
          if (this.channelId && socket.connected) socket.emit('voice:signal', { to: from, channelId: this.channelId, data: { type: 'description', description: pc.localDescription } });
        } catch {
          /* ignore */
        }
      }
    } else if (data.type === 'candidate') {
      const peer = this.peers.get(from);
      if (peer) {
        try {
          await peer.pc.addIceCandidate(data.candidate);
        } catch {
          /* ignore */
        }
      }
    }
  }

  private attachRemoteMedia(userId: string, stream: MediaStream, kind: string) {
    if (kind === 'video') {
      let v = this.videoEls.get(userId);
      if (!v) {
        v = document.createElement('video');
        v.autoplay = true;
        v.playsInline = true;
        v.muted = useStore.getState().selfVoice.selfDeaf;
        v.className = 'hidden';
        document.body.appendChild(v);
        this.videoEls.set(userId, v);
      }
      v.srcObject = stream;
      void v.play().catch(() => null);
    } else {
      let a = this.audioEls.get(userId);
      if (!a) {
        a = document.createElement('audio');
        a.autoplay = true;
        a.muted = useStore.getState().selfVoice.selfDeaf;
        document.body.appendChild(a);
        this.audioEls.set(userId, a);
      }
      // Use an audio-only clone of the remote stream so video tracks don't get played twice.
      const audioOnly = new MediaStream(stream.getAudioTracks());
      a.srcObject = audioOnly;
      void a.play().catch(() => null);
    }
    // Publish stream to UI
    const hasVideo = stream.getVideoTracks().some((t) => t.readyState === 'live');
    useStore.getState().setStream(userId, { stream, camera: hasVideo, screen: hasVideo });
  }

  private removePeer(userId: string) {
    const peer = this.peers.get(userId);
    if (peer) {
      try {
        peer.pc.onicecandidate = null;
        peer.pc.ontrack = null;
        peer.pc.onnegotiationneeded = null;
        peer.pc.close();
      } catch {
        /* ignore */
      }
      this.peers.delete(userId);
    }
    const a = this.audioEls.get(userId);
    if (a) {
      a.srcObject = null;
      a.remove();
      this.audioEls.delete(userId);
    }
    const v = this.videoEls.get(userId);
    if (v) {
      v.srcObject = null;
      v.remove();
      this.videoEls.delete(userId);
    }
    useStore.getState().setStream(userId, null);
  }

  // ---------- Speaking detection (local mic) ----------
  private startSpeakingDetection() {
    this.stopSpeakingDetection();
    if (!this.localStream) return;
    try {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      this.audioCtx = new AC();
      const source = this.audioCtx.createMediaStreamSource(this.localStream);
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 512;
      source.connect(this.analyser);
      this.speakingTimer = window.setInterval(() => {
        if (!this.analyser) return;
        const data = new Uint8Array(this.analyser.frequencyBinCount);
        this.analyser.getByteFrequencyData(data);
        let sum = 0;
        for (const v of data) sum += v;
        const avg = sum / data.length;
        const speaking = avg > 14 && !useStore.getState().selfVoice.selfMute;
        if (speaking !== this.wasSpeaking) {
          this.wasSpeaking = speaking;
          if (socket.connected) socket.emit('voice:speaking', { speaking });
        }
      }, 250);
    } catch {
      /* ignore */
    }
  }

  private stopSpeakingDetection() {
    if (this.speakingTimer) window.clearInterval(this.speakingTimer);
    this.speakingTimer = null;
    if (socket.connected && this.wasSpeaking) socket.emit('voice:speaking', { speaking: false });
    this.wasSpeaking = false;
    try {
      this.audioCtx?.close();
    } catch {
      /* ignore */
    }
    this.audioCtx = null;
    this.analyser = null;
  }

  // ---------- DM call ringing ----------
  startOutgoingRing() {
    this.stopRing();
    sounds.outgoingRing();
    this.ringTimer = window.setInterval(() => sounds.outgoingRing(), 2500);
  }
  stopRing() {
    if (this.ringTimer) window.clearInterval(this.ringTimer);
    this.ringTimer = null;
  }
}

export const voice = new VoiceManager();
export { VoiceManager };
