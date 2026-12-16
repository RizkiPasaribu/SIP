/** Status koneksi/registrasi SIP yang diekspos ke UI. */
export type ConnectionState = 'disconnected' | 'connecting' | 'registered' | 'failed';

/** Status siklus hidup panggilan. */
export type CallState =
  | 'idle'
  | 'ringing-out'
  | 'ringing-in'
  | 'connecting'
  | 'in-call'
  | 'held';

export type CallDirection = 'incoming' | 'outgoing';

export type HistoryOutcome = 'completed' | 'missed' | 'rejected' | 'failed';

/** Konfigurasi akun SIP yang dimasukkan pengguna pada layar login. */
export interface SipConfig {
  websocketUrl: string;
  sipUri: string;
  password: string;
  displayName?: string;
  authorizationUser?: string;
  registerExpires?: number;
  stunServer?: string;
  turnServer?: string;
  turnUsername?: string;
  turnPassword?: string;
}

/** Informasi panggilan yang sedang berlangsung. */
export interface CallInfo {
  id: string;
  number: string;
  displayName: string;
  direction: CallDirection;
  startTime?: Date;
}

/** Satu entri riwayat panggilan lokal. */
export interface CallHistoryEntry {
  id: string;
  number: string;
  displayName: string;
  direction: CallDirection;
  outcome: HistoryOutcome;
  timestamp: Date;
  /** Durasi dalam detik. */
  duration: number;
}
