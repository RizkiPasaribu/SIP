# Local SIP PBX untuk testing (Asterisk + WebSocket)

Server SIP lokal berbasis Docker agar seluruh fitur softphone bisa diuji tanpa
PBX eksternal. Menggunakan Asterisk 20 dengan transport `ws` pada port `8088`.

## Menjalankan

```bash
cd local-pbx
docker compose up -d --build
docker compose logs -f asterisk   # opsional, untuk melihat log
```

Berhenti:

```bash
docker compose down
```

## Akun uji

| Ekstensi | Password | SIP URI |
| --- | --- | --- |
| 1001 | `secret1001` | `sip:1001@127.0.0.1` |
| 1002 | `secret1002` | `sip:1002@127.0.0.1` |
| 1003 | `secret1003` | `sip:1003@127.0.0.1` |

Isi form di aplikasi:

- **WebSocket URL:** `ws://127.0.0.1:8088/ws`
- **SIP URI:** `sip:1001@127.0.0.1` (atau 1002 / 1003)
- **Password:** sesuai tabel

Gunakan dua tab/browser berbeda untuk mendaftarkan dua ekstensi sekaligus
(mis. tab A = 1001, tab B = 1002), lalu panggil `1002` dari tab A.

> Karena memakai `ws://` (bukan `wss://`), jalankan Angular di `http://localhost`
> atau `http://127.0.0.1`. Browser menganggap localhost sebagai origin aman.

## Nomor uji tambahan

- `6000` — **Echo test**: ucapan kamu dikembalikan, berguna untuk memastikan
  mikrofon dan speaker/WebRTC bekerja dua arah.

## Perintah berguna

```bash
docker exec -it sip-softphone-pbx asterisk -rvv
```

Di CLI Asterisk:

```
pjsip show endpoints          # lihat endpoint & status registrasi
pjsip show contacts           # lihat kontak aktif (browser yang terdaftar)
core show channels            # lihat panggilan aktif
```

## Catatan

- `network_mode: host` dipakai agar RTP/ICE WebRTC tidak melewati NAT Docker.
- Sertifikat DTLS self-signed dibangkitkan otomatis oleh image saat startup;
  browser tidak perlu mempercayainya karena WebRTC memverifikasi lewat
  fingerprint SDP.
- Konfigurasi ada di `asterisk-conf/` dan disalin ke image saat build.
