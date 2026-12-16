import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Subscription, combineLatest } from 'rxjs';

import {
  type CallState,
  type ConnectionState,
  type HistoryOutcome,
  type SipConfig,
} from '../../models/sip.models';
import { SipService } from '../../services/sip.service';

interface KeypadKey {
  key: string;
  sub: string;
}

@Component({
  selector: 'app-dialer',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './dialer.component.html',
  styleUrl: './dialer.component.scss',
})
export class DialerComponent implements OnInit, OnDestroy {
  private readonly sip = inject(SipService);
  private readonly subscriptions = new Subscription();
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private currentCallState: CallState = 'idle';

  readonly vm$ = combineLatest({
    connection: this.sip.connectionState$,
    callState: this.sip.callState$,
    call: this.sip.currentCall$,
    duration: this.sip.callDuration$,
    muted: this.sip.muted$,
    held: this.sip.held$,
    history: this.sip.callHistory$,
  });

  readonly keypad: KeypadKey[] = [
    { key: '1', sub: '' },
    { key: '2', sub: 'ABC' },
    { key: '3', sub: 'DEF' },
    { key: '4', sub: 'GHI' },
    { key: '5', sub: 'JKL' },
    { key: '6', sub: 'MNO' },
    { key: '7', sub: 'PQRS' },
    { key: '8', sub: 'TUV' },
    { key: '9', sub: 'WXYZ' },
    { key: '*', sub: '' },
    { key: '0', sub: '+' },
    { key: '#', sub: '' },
  ];

  readonly connectionLabels: Record<ConnectionState, string> = {
    disconnected: 'Terputus',
    connecting: 'Menghubungkan...',
    registered: 'Terdaftar',
    failed: 'Gagal',
  };

  readonly callStateLabels: Record<CallState, string> = {
    idle: 'Siap',
    'ringing-out': 'Memanggil...',
    'ringing-in': 'Panggilan masuk',
    connecting: 'Menghubungkan panggilan...',
    'in-call': 'Dalam panggilan',
    held: 'Panggilan ditahan',
  };

  readonly historyLabels: Record<HistoryOutcome, string> = {
    completed: 'Panggilan selesai',
    missed: 'Panggilan tak terjawab',
    rejected: 'Ditolak',
    failed: 'Gagal',
  };

  // ---- Form state -----------------------------------------------------------
  websocketUrl = '';
  sipUri = '';
  password = '';
  displayName = '';
  authorizationUser = '';
  registerExpires = 3600;
  stunServer = 'stun:stun.l.google.com:19302';
  turnServer = '';
  turnUsername = '';
  turnPassword = '';
  showAdvanced = false;
  dialNumber = '';
  toast: string | null = null;

  ngOnInit(): void {
    this.subscriptions.add(
      this.sip.callState$.subscribe((state) => (this.currentCallState = state))
    );
    this.subscriptions.add(
      this.sip.connectionState$.subscribe((state) => {
        if (state === 'registered') {
          this.clearToast();
        }
      })
    );
    this.subscriptions.add(
      this.sip.error$.subscribe((message) => this.showToast(message))
    );
    this.subscriptions.add(
      this.sip.dtmf$.subscribe((tone) => this.showToast(`DTMF: ${tone}`))
    );
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
    if (this.toastTimer !== null) {
      clearTimeout(this.toastTimer);
    }
  }

  // ---- Actions --------------------------------------------------------------

  connect(): void {
    if (!this.websocketUrl.trim() || !this.sipUri.trim() || !this.password) {
      this.showToast('Lengkapi WebSocket URL, SIP URI, dan password.');
      return;
    }

    const config: SipConfig = {
      websocketUrl: this.websocketUrl,
      sipUri: this.sipUri,
      password: this.password,
      displayName: this.displayName,
      authorizationUser: this.authorizationUser,
      registerExpires: this.registerExpires,
      stunServer: this.stunServer,
      turnServer: this.turnServer,
      turnUsername: this.turnUsername,
      turnPassword: this.turnPassword,
    };
    this.sip.connect(config);
  }

  disconnect(): void {
    this.sip.disconnect();
  }

  /** Menekan angka: DTMF saat aktif, otherwise menambah digit tujuan. */
  pressKey(key: string): void {
    if (this.currentCallState === 'in-call' || this.currentCallState === 'held') {
      this.sip.sendDtmf(key);
      return;
    }
    if (this.currentCallState !== 'idle') {
      return;
    }
    if (this.dialNumber.length < 32) {
      this.dialNumber += key;
    }
  }

  backspace(): void {
    this.dialNumber = this.dialNumber.slice(0, -1);
  }

  makeCall(): void {
    const target = this.dialNumber.trim();
    if (!target) {
      this.showToast('Masukkan nomor atau ekstensi tujuan.');
      return;
    }
    this.sip.call(target);
  }

  answer(): void {
    this.sip.answer();
  }

  reject(): void {
    this.sip.reject();
  }

  hangUp(): void {
    this.sip.hangUp();
  }

  toggleMute(): void {
    this.sip.toggleMute();
  }

  toggleHold(): void {
    this.sip.toggleHold();
  }

  clearHistory(): void {
    this.sip.clearHistory();
  }

  // ---- Formatters -----------------------------------------------------------

  formatDuration(totalSeconds: number): string {
    const seconds = Math.max(0, Math.floor(totalSeconds));
    const minutes = Math.floor(seconds / 60);
    const rest = seconds % 60;
    return `${this.pad(minutes)}:${this.pad(rest)}`;
  }

  formatClock(value: Date | string): string {
    return new Date(value).toLocaleTimeString('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  private pad(value: number): string {
    return value.toString().padStart(2, '0');
  }

  private showToast(message: string): void {
    this.toast = message;
    if (this.toastTimer !== null) {
      clearTimeout(this.toastTimer);
    }
    this.toastTimer = setTimeout(() => {
      this.toast = null;
      this.toastTimer = null;
    }, 5000);
  }

  private clearToast(): void {
    this.toast = null;
    if (this.toastTimer !== null) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
  }
}
