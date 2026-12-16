import { Injectable, OnDestroy } from '@angular/core';
import { BehaviorSubject, Subject, Subscription, interval } from 'rxjs';
import { UA, WebSocketInterface } from 'jssip';
import type { RTCSessionEvent, UAConfiguration } from 'jssip/lib/UA';
import type {
  EndEvent,
  IncomingDTMFEvent,
  OutgoingDTMFEvent,
  PeerConnectionEvent,
  RTCSession,
} from 'jssip/lib/RTCSession';

import {
  type CallHistoryEntry,
  type CallInfo,
  type CallState,
  type ConnectionState,
  type HistoryOutcome,
  type SipConfig,
} from '../models/sip.models';

const HISTORY_STORAGE_KEY = 'sip-softphone.call-history';
const MAX_HISTORY_ENTRIES = 50;
const DEFAULT_STUN = 'stun:stun.l.google.com:19302';

/**
 * Singleton service yang mengelola seluruh siklus hidup JsSIP.UA dan RTCSession.
 * Setiap event JsSIP diterjemahkan ke BehaviorSubject/Subject RxJS sehingga
 * perubahan state otomatis sinkron dengan change detection Angular.
 */
@Injectable({ providedIn: 'root' })
export class SipService implements OnDestroy {
  // ---- State streams (RxJS) -------------------------------------------------
  readonly connectionState$ = new BehaviorSubject<ConnectionState>('disconnected');
  readonly callState$ = new BehaviorSubject<CallState>('idle');
  readonly currentCall$ = new BehaviorSubject<CallInfo | null>(null);
  readonly callDuration$ = new BehaviorSubject<number>(0);
  readonly muted$ = new BehaviorSubject<boolean>(false);
  readonly held$ = new BehaviorSubject<boolean>(false);
  readonly callHistory$ = new BehaviorSubject<CallHistoryEntry[]>(this.loadHistory());
  readonly error$ = new Subject<string>();
  readonly dtmf$ = new Subject<string>();

  // ---- Internal -------------------------------------------------------------
  private ua: UA | null = null;
  private session: RTCSession | null = null;
  private config: SipConfig | null = null;
  private remoteAudio: HTMLAudioElement | null = null;
  private audioContext: AudioContext | null = null;
  private ringTimer: ReturnType<typeof setInterval> | null = null;
  private ringGain: GainNode | null = null;
  private timerSubscription: Subscription | null = null;
  private manualDisconnect = false;

  // ---- Public API -----------------------------------------------------------

  /** Membuat UA, memasang event handler, lalu memulai registrasi SIP. */
  connect(config: SipConfig): void {
    if (this.ua) {
      this.disconnect();
    }

    this.config = config;
    this.manualDisconnect = false;
    this.connectionState$.next('connecting');
    this.unlockAudio();

    try {
      const socket = new WebSocketInterface(config.websocketUrl.trim());
      const uaConfig: UAConfiguration = {
        sockets: [socket],
        uri: config.sipUri.trim(),
        password: config.password,
        display_name: config.displayName?.trim() || undefined,
        authorization_user: config.authorizationUser?.trim() || undefined,
        register: true,
        register_expires: config.registerExpires || 3600,
        // Bawaan JsSIP: auto-reconnect WebSocket saat koneksi putus sementara.
        connection_recovery_min_interval: 2,
        connection_recovery_max_interval: 30,
        no_answer_timeout: 60,
        session_timers: true,
        user_agent: 'SIP Softphone (Angular/JsSIP)',
      };

      this.ua = new UA(uaConfig);
      this.bindUaEvents(this.ua);
      this.ua.start();
    } catch (error: unknown) {
      this.connectionState$.next('failed');
      this.error$.next('Gagal menginisialisasi klien SIP: ' + this.formatError(error));
    }
  }

  /** Menghentikan UA dan mengembalikan seluruh state ke kondisi awal. */
  disconnect(): void {
    this.manualDisconnect = true;
    this.stopRingtone();
    this.stopTimer();

    try {
      this.session?.terminate();
    } catch {
      // Session mungkin sudah berakhir; abaikan.
    }
    this.session = null;

    try {
      this.ua?.stop();
    } catch {
      // UA mungkin belum pernah start; abaikan.
    }
    this.ua = null;

    this.connectionState$.next('disconnected');
    this.resetCallState();
    this.releaseRemoteAudio();
  }

  /** Memulai panggilan keluar ke nomor/ekstensi tujuan. */
  call(target: string): void {
    const ua = this.ua;
    const number = target.trim();
    if (!ua || !number || this.session) {
      return;
    }
    if (!ua.isRegistered()) {
      this.error$.next('SIP belum terdaftar. Hubungkan akun terlebih dahulu.');
      return;
    }

    this.unlockAudio();
    try {
      ua.call(number, {
        mediaConstraints: { audio: true, video: false },
        pcConfig: this.buildPeerConnectionConfig(),
      });
    } catch (error: unknown) {
      this.error$.next('Gagal memulai panggilan: ' + this.formatError(error));
    }
  }

  /** Menjawab panggilan masuk. */
  answer(): void {
    const session = this.session;
    if (!session || this.callState$.value !== 'ringing-in') {
      return;
    }

    this.unlockAudio();
    this.stopRingtone();
    this.callState$.next('connecting');
    try {
      session.answer({
        mediaConstraints: { audio: true, video: false },
        pcConfig: this.buildPeerConnectionConfig(),
      });
    } catch (error: unknown) {
      this.error$.next('Gagal menjawab panggilan: ' + this.formatError(error));
    }
  }

  /** Menolak panggilan masuk. */
  reject(): void {
    if (this.callState$.value !== 'ringing-in') {
      return;
    }
    this.stopRingtone();
    try {
      this.session?.terminate({ status_code: 486, reason_phrase: 'Busy Here' });
    } catch {
      this.finishCallLocal();
    }
  }

  /** Mengakhiri panggilan yang sedang aktif. */
  hangUp(): void {
    if (!this.session) {
      return;
    }
    try {
      this.session.terminate();
    } catch {
      this.finishCallLocal();
    }
  }

  /** Mute / unmute mikrofon lokal. */
  toggleMute(): void {
    const session = this.session;
    if (!session || !this.isActiveCall()) {
      return;
    }

    const nextMuted = !this.muted$.value;
    try {
      if (nextMuted) {
        session.mute({ audio: true, video: false });
      } else {
        session.unmute({ audio: true, video: false });
      }
      this.muted$.next(nextMuted);
    } catch (error: unknown) {
      this.error$.next('Gagal mengubah status mikrofon: ' + this.formatError(error));
    }
  }

  /** Hold / unhold panggilan (state final berasal dari event JsSIP). */
  toggleHold(): void {
    const session = this.session;
    if (!session || !this.isActiveCall()) {
      return;
    }

    try {
      if (this.held$.value) {
        session.unhold();
      } else {
        session.hold();
      }
    } catch (error: unknown) {
      this.error$.next('Gagal mengubah status hold: ' + this.formatError(error));
    }
  }

  /** Mengirim tone DTMF (0-9, *, #, A-D) selama panggilan aktif. */
  sendDtmf(tones: string): void {
    if (!this.session || !this.isActiveCall() || !tones) {
      return;
    }

    try {
      this.session.sendDTMF(tones, { duration: 120, interToneGap: 70 });
      this.dtmf$.next(tones);
    } catch (error: unknown) {
      this.error$.next('Gagal mengirim DTMF: ' + this.formatError(error));
    }
  }

  clearHistory(): void {
    this.callHistory$.next([]);
    this.persistHistory();
  }

  ngOnDestroy(): void {
    this.disconnect();
    this.error$.complete();
    this.dtmf$.complete();
    this.connectionState$.complete();
    this.callState$.complete();
    this.currentCall$.complete();
    this.callDuration$.complete();
    this.muted$.complete();
    this.held$.complete();
    this.callHistory$.complete();
  }

  // ---- UA events ------------------------------------------------------------

  private bindUaEvents(ua: UA): void {
    ua.on('connecting', () => {
      if (!this.manualDisconnect) {
        this.connectionState$.next('connecting');
      }
    });

    ua.on('connected', () => {
      if (!this.manualDisconnect && !ua.isRegistered()) {
        this.connectionState$.next('connecting');
      }
    });

    ua.on('disconnected', (event) => {
      if (this.manualDisconnect) {
        return;
      }
      this.connectionState$.next('disconnected');
      if (event.error) {
        this.error$.next(`Koneksi WebSocket terputus (${event.code ?? 'unknown'})`);
      }
      this.cleanupCall();
    });

    ua.on('registered', () => {
      this.connectionState$.next('registered');
    });

    ua.on('unregistered', () => {
      if (!this.manualDisconnect) {
        this.connectionState$.next('disconnected');
      }
    });

    ua.on('registrationFailed', (event) => {
      if (this.manualDisconnect) {
        return;
      }
      this.connectionState$.next('failed');
      const cause = event.cause ? ` (${event.cause})` : '';
      this.error$.next('Registrasi SIP gagal' + cause);
    });

    // Event ini dipancarkan untuk panggilan masuk maupun keluar.
    ua.on('newRTCSession', (event: RTCSessionEvent) => {
      this.onNewSession(event);
    });
  }

  private onNewSession(event: RTCSessionEvent): void {
    const session = event.session;
    this.session = session;
    this.resetCallState();
    this.releaseRemoteAudio();

    const identity = session.remote_identity;
    const number = identity?.uri?.user ?? '';
    const displayName = identity?.display_name ?? number ?? 'Penelepon';

    const call: CallInfo = {
      id: session.id,
      number: number || displayName,
      displayName: displayName || number || 'Penelepon',
      direction: (event.originator as string) === 'remote' ? 'incoming' : 'outgoing',
    };
    this.currentCall$.next(call);

    if (call.direction === 'incoming') {
      this.callState$.next('ringing-in');
      this.startRingtone();
    } else {
      this.callState$.next('ringing-out');
    }

    this.bindSessionEvents(session);
  }

  // ---- RTCSession events ----------------------------------------------------

  private bindSessionEvents(session: RTCSession): void {
    // JsSIP 3.x tidak membuat elemen audio sendiri — aplikasi wajib
    // mengikat remote MediaStream ke elemen <audio> melalui event ini.
    session.on('peerconnection', (event: PeerConnectionEvent) => {
      event.peerconnection.ontrack = (trackEvent: RTCTrackEvent) => {
        const stream = trackEvent.streams[0];
        if (!stream) {
          return;
        }
        this.ensureRemoteAudio();
        const audio = this.remoteAudio!;
        if (audio.srcObject !== stream) {
          audio.srcObject = stream;
          this.unlockAudio();
          audio.play().catch(() => {
            this.error$.next(
              'Autoplay audio diblokir browser. Klik pada halaman untuk mengizinkan pemutaran suara.'
            );
          });
        }
      };
    });

    session.on('progress', () => {
      if (this.callState$.value === 'ringing-out') {
        this.callState$.next('ringing-out');
      }
    });

    session.on('confirmed', () => {
      this.stopRingtone();
      this.callState$.next('in-call');
      const now = new Date();
      const call = this.currentCall$.value;
      if (call) {
        this.currentCall$.next({ ...call, startTime: now });
      }
      // Timer dimulai sejak panggilan confirmed, sesuai PRD.
      this.startTimer(now);
    });

    session.on('ended', (event: EndEvent) => this.finishCall(event, false));
    session.on('failed', (event: EndEvent) => this.finishCall(event, true));

    session.on('muted', (event) => {
      if (event.audio) {
        this.muted$.next(true);
      }
    });

    session.on('unmuted', (event) => {
      if (event.audio) {
        this.muted$.next(false);
      }
    });

    session.on('hold', () => {
      this.held$.next(true);
      this.callState$.next('held');
    });

    session.on('unhold', () => {
      this.held$.next(false);
      if (this.callState$.value === 'held') {
        this.callState$.next('in-call');
      }
    });

    session.on('newDTMF', (event: IncomingDTMFEvent | OutgoingDTMFEvent) => {
      if ((event.originator as string) === 'remote') {
        this.dtmf$.next(event.dtmf.tone);
      }
    });

    session.on('getusermediafailed', (error: unknown) => {
      this.error$.next('Gagal mengakses mikrofon: ' + this.formatError(error));
    });
  }

  // ---- Call lifecycle helpers ----------------------------------------------

  private finishCall(event: EndEvent, failed: boolean): void {
    const call = this.currentCall$.value;
    if (call) {
      const duration = this.callDuration$.value;
      const wasEstablished =
        duration > 0 ||
        this.callState$.value === 'in-call' ||
        this.callState$.value === 'held';

      let outcome: HistoryOutcome;
      if (wasEstablished) {
        outcome = 'completed';
      } else if (call.direction === 'incoming') {
        outcome =
          (event.originator as string) === 'local' || event.cause === 'Canceled'
            ? 'rejected'
            : 'missed';
      } else {
        outcome = 'failed';
      }

      this.appendHistory(call, outcome, duration);
    }

    const benignCauses = ['Bye', 'Canceled', 'Rejected', 'OK'];
    if (failed && event.cause && !benignCauses.includes(event.cause)) {
      this.error$.next('Panggilan gagal: ' + event.cause);
    }

    this.cleanupCall();
  }

  /** Fallback saat terminate() melempar exception sehingga event ended tidak fired. */
  private finishCallLocal(): void {
    const call = this.currentCall$.value;
    if (call) {
      const outcome: HistoryOutcome = call.direction === 'incoming' ? 'rejected' : 'failed';
      this.appendHistory(call, outcome, this.callDuration$.value);
    }
    this.cleanupCall();
  }

  private cleanupCall(): void {
    this.stopRingtone();
    this.stopTimer();
    this.session = null;
    this.resetCallState();
    this.releaseRemoteAudio();
  }

  private resetCallState(): void {
    this.stopTimer();
    this.callDuration$.next(0);
    this.muted$.next(false);
    this.held$.next(false);
    this.callState$.next('idle');
    this.currentCall$.next(null);
  }

  private appendHistory(call: CallInfo, outcome: HistoryOutcome, duration: number): void {
    const entry: CallHistoryEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      number: call.number,
      displayName: call.displayName,
      direction: call.direction,
      outcome,
      timestamp: new Date(),
      duration,
    };
    this.callHistory$.next([entry, ...this.callHistory$.value].slice(0, MAX_HISTORY_ENTRIES));
    this.persistHistory();
  }

  private isActiveCall(): boolean {
    return ['connecting', 'in-call', 'held'].includes(this.callState$.value);
  }

  // ---- Media / audio --------------------------------------------------------

  private buildPeerConnectionConfig(): RTCConfiguration {
    const iceServers: RTCIceServer[] = [];
    const cfg = this.config;

    if (cfg?.stunServer?.trim()) {
      iceServers.push({ urls: cfg.stunServer.trim() });
    } else {
      iceServers.push({ urls: DEFAULT_STUN });
    }

    if (cfg?.turnServer?.trim()) {
      iceServers.push({
        urls: cfg.turnServer.trim(),
        username: cfg.turnUsername?.trim() || undefined,
        credential: cfg.turnPassword || undefined,
      });
    }

    return { iceServers };
  }

  private ensureRemoteAudio(): void {
    if (!this.remoteAudio) {
      this.remoteAudio = new Audio();
      this.remoteAudio.autoplay = true;
    }
  }

  private releaseRemoteAudio(): void {
    if (!this.remoteAudio) {
      return;
    }
    this.remoteAudio.pause();
    this.remoteAudio.srcObject = null;
    this.remoteAudio = null;
  }

  /**
   * AudioContext harus di-resume setelah interaksi pengguna (klik tombol
   * Connect/Call). Tanpa ini browser memblokir nada dering dan audio.
   */
  private unlockAudio(): void {
    const AudioContextCtor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextCtor) {
      return;
    }
    if (!this.audioContext) {
      this.audioContext = new AudioContextCtor();
    }
    if (this.audioContext.state === 'suspended') {
      void this.audioContext.resume().catch(() => undefined);
    }
  }

  /** Nada dering 440+480 Hz dengan pola 1 detik bunyi / 3 detik diam. */
  private startRingtone(): void {
    this.stopRingtone();
    this.unlockAudio();
    const ctx = this.audioContext;
    if (!ctx) {
      return;
    }

    const playBurst = (): void => {
      const now = ctx.currentTime;
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(0.12, now + 0.05);
      gain.gain.setValueAtTime(0.12, now + 0.95);
      gain.gain.linearRampToValueAtTime(0, now + 1);
      gain.connect(ctx.destination);
      this.ringGain = gain;

      for (const frequency of [440, 480]) {
        const oscillator = ctx.createOscillator();
        oscillator.type = 'sine';
        oscillator.frequency.value = frequency;
        oscillator.connect(gain);
        oscillator.start(now);
        oscillator.stop(now + 1);
      }
    };

    playBurst();
    this.ringTimer = setInterval(playBurst, 4000);
  }

  private stopRingtone(): void {
    if (this.ringTimer !== null) {
      clearInterval(this.ringTimer);
      this.ringTimer = null;
    }
    if (this.ringGain && this.audioContext) {
      const now = this.audioContext.currentTime;
      this.ringGain.gain.cancelScheduledValues(now);
      this.ringGain.gain.setValueAtTime(this.ringGain.gain.value, now);
      this.ringGain.gain.linearRampToValueAtTime(0, now + 0.05);
      this.ringGain = null;
    }
  }

  // ---- Timer ----------------------------------------------------------------

  private startTimer(start: Date): void {
    this.stopTimer();
    this.callDuration$.next(0);
    this.timerSubscription = interval(1000).subscribe(() => {
      this.callDuration$.next(Math.max(0, Math.floor((Date.now() - start.getTime()) / 1000)));
    });
  }

  private stopTimer(): void {
    this.timerSubscription?.unsubscribe();
    this.timerSubscription = null;
  }

  // ---- History persistence --------------------------------------------------

  private loadHistory(): CallHistoryEntry[] {
    try {
      const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
      if (!raw) {
        return [];
      }
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        return [];
      }
      return parsed.map((item) => ({
        ...(item as CallHistoryEntry),
        timestamp: new Date((item as CallHistoryEntry).timestamp),
      }));
    } catch {
      return [];
    }
  }

  private persistHistory(): void {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(this.callHistory$.value));
    } catch {
      // localStorage bisa tidak tersedia (mode privat); riwayat tetap hidup di memory.
    }
  }

  private formatError(error: unknown): string {
    if (error instanceof Error) {
      return error.message;
    }
    if (typeof error === 'string') {
      return error;
    }
    return 'terjadi kesalahan yang tidak diketahui';
  }
}
