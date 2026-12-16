# SIP Softphone (Angular + JsSIP + WebRTC)

Softphone berbasis browser yang dibangun sesuai `PRD.md`: klien SIP over WebSocket
menggunakan **Angular 18**, **JsSIP 3.14**, dan **WebRTC** untuk panggilan suara
langsung dari browser tanpa aplikasi desktop.

## Fitur

| ID | Fitur | Status |
| --- | --- | --- |
| FR-01 | Registrasi & autentikasi SIP, status real-time (Terputus / Menghubungkan / Terdaftar / Gagal) | ✅ |
| FR-02 | Panggilan keluar melalui dialpad atau input teks | ✅ |
| FR-03 | Panggilan masuk dengan caller ID, notifikasi + nada dering, tombol Jawab/Tolak | ✅ |
| FR-04 | Kontrol dalam panggilan: Hang Up, Mute/Unmute, Hold/Unhold | ✅ |
| FR-05 | DTMF (0-9, `*`, `#`) saat panggilan aktif | ✅ |
| FR-06 | Timer panggilan `MM:SS` mulai dari event `confirmed` | ✅ |
| FR-07 | Riwayat panggilan lokal (Incoming / Outgoing / Missed / Rejected / Failed) | ✅ |

Fitur pendukung: auto-reconnect WebSocket bawaan JsSIP, konfigurasi STUN/TURN,
persistensi riwayat di `localStorage`, dan penanganan browser autoplay policy.

## Menjalankan

```bash
npm install
npm start          # http://localhost:4200
```

### Testing penuh di lokal (tanpa PBX eksternal)

Repo ini menyertakan PBX Asterisk lokal lewat Docker:

```bash
npm run pbx:up     # start Asterisk + SIP over WebSocket di ws://127.0.0.1:8088/ws
npm start          # di terminal lain
```

Akun uji: `1001` / `secret1001`, `1002` / `secret1002`, `1003` / `secret1003`
(SIP URI `sip:1001@127.0.0.1`, dst.). Buka dua tab untuk mendaftarkan dua
ekstensi dan saling memanggil. Nomor `6000` adalah echo test untuk audio.
Detail lengkap ada di [`local-pbx/README.md`](./local-pbx/README.md).

Build produksi:

```bash
npm run build      # output: dist/sip-softphone
```

## Konfigurasi akun

Pada layar awal masukkan:

- **WebSocket URL** — endpoint SIP WebSocket PBX, mis. `wss://pbx.domain.com:8089/ws`
- **SIP URI** — identitas pengguna, mis. `sip:1001@pbx.domain.com`
- **Password** — password SIP
- **Nama tampilan** *(opsional)* — caller ID yang dikirim
- **STUN/TURN** *(opsional, lewat panel "Tampilkan pengaturan STUN/TURN")* —
  default `stun:stun.l.google.com:19302`. Isi TURN (`turn:host:3478` + kredensial)
  jika jaringan memblokir ICE langsung.

> ⚠️ Kredensial disimpan hanya di memory komponen saat aplikasi berjalan.
> Untuk produksi, simpan token di backend/secure storage dan jangan hardcode.

## Persyaratan lingkungan

- HTTPS wajib di produksi agar `navigator.mediaDevices.getUserMedia` tersedia;
  `http://localhost` dikecualikan untuk development.
- Koneksi SIP harus `wss://` di produksi.
- Browser terbaru: Chrome, Firefox, Edge.
- Akses mikrofon harus diizinkan pengguna.

## Arsitektur

```
src/app/
├── models/sip.models.ts            # Tipe state, konfigurasi, riwayat
├── services/sip.service.ts         # Singleton: JsSIP.UA, RTCSession, audio, RxJS
├── components/dialer/              # UI: login, dialpad, in-call, incoming, riwayat
└── app.component.ts                # Root shell
```

- **`SipService`** (`providedIn: 'root'`) memiliki seluruh event handler JsSIP.
  Event diterjemahkan ke `BehaviorSubject`/`Subject` RxJS:
  `connectionState$`, `callState$`, `currentCall$`, `callDuration$`, `muted$`,
  `held$`, `callHistory$`, `error$`, `dtmf$`. Komponen hanya melakukan subscribe
  lewat `async` pipe sehingga change detection Angular tetap sinkron.
- Remote audio diikat manual dari event `peerconnection` (`ontrack`) ke elemen
  `<audio>` — perilaku resmi JsSIP 3.x.
- Nada dering dan ringback tidak memakai aset eksternal; dibangkitkan dengan
  Web Audio API dan di-unlock setelah interaksi klik pengguna.

## Alur panggilan

1. Klik **Hubungkan & Daftar** → UA dimulai → status `Terdaftar`.
2. Masukkan ekstensi → tekan tombol angka / ketik → **Panggil** →
   status `Memanggil...` → setelah `confirmed` → `Dalam panggilan` + timer jalan.
3. Panggilan masuk → overlay + nada dering → **Jawab** atau **Tolak**.
4. Saat aktif: **Mute**, **Hold**, **Hang Up**, dan pad **DTMF** tersedia.

## Deploy

Pastikan reverse proxy meneruskan upgrade WebSocket untuk path SIP,contoh Nginx:

```nginx
location /ws {
    proxy_pass https://pbx.internal:8089;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
}
```

Layani `dist/sip-softphone/browser` melalui HTTPS.

## Referensi

Spesifikasi lengkap ada di [`PRD.md`](./PRD.md).
