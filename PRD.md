Product Requirements Document (PRD): Angular WebRTC Softphone (JsSIP)

Versi Dokumen: 1.0
Tanggal: 2 Desember 2026
Status: Draft
Tech Stack Utama: Angular (Frontend), JsSIP (SIP over WebSocket), WebRTC

1. Ringkasan Eksekutif (Overview)

Aplikasi ini adalah klien telepon berbasis web (browser-based softphone) yang dibangun menggunakan framework Angular dan pustaka JsSIP. Tujuan utamanya adalah memungkinkan pengguna melakukan dan menerima panggilan suara (VoIP) langsung dari browser tanpa perlu menginstal aplikasi pihak ketiga (desktop softphone).

2. Tujuan & Metrik Keberhasilan (Goals & Success Metrics)

• Tujuan Utama: Menyediakan antarmuka panggilan suara yang stabil, ringan, dan terintegrasi di dalam aplikasi web Angular.
• Metrik Keberhasilan:
• Tingkat keberhasilan registrasi SIP ke server PBX ≥ 99%.
• Waktu koneksi panggilan (call setup time) < 3 detik.
• Kualitas audio jernih tanpa echo atau one-way audio pada jaringan standar.

3. Target Pengguna (User Persona)

• Customer Service / Call Center Agent: Membutuhkan dialer yang cepat untuk menghubungi pelanggan dan menerima panggilan masuk sambil melihat data di browser.
• Internal Staff: Membutuhkan komunikasi antar-ekstensi secara praktis dari perangkat kerja masing-masing.

4. Kebutuhan Fungsional (Functional Requirements)

ID Fitur Deskripsi & Kriteria Penerimaan (Acceptance Criteria) Prioritas
FR-01 SIP Registration & Auth Pengguna dapat menghubungkan akun SIP (WebSocket URL, SIP URI, Password). Sistem menampilkan status koneksi secara real-time (Disconnected, Connecting, Registered, Failed). P0 (Wajib)
FR-02 Outbound Call (Panggilan Keluar) Pengguna dapat memasukkan nomor/ekstensi tujuan melalui dialpad atau input teks, lalu menekan tombol Call. Audio mikrofon dikirim dan suara lawan bicara terdengar. P0 (Wajib)
FR-03 Inbound Call (Panggilan Masuk) Saat ada panggilan masuk, UI menampilkan notifikasi visual beserta identitas penelepon (Caller ID) dan tombol Answer serta Reject. P0 (Wajib)
FR-04 In-Call Controls Selama panggilan aktif (In Call), pengguna dapat menekan tombol Hang Up (akhiri panggilan), Mute/Unmute mikrofon, dan Hold/Unhold panggilan. P0 (Wajib)
FR-05 DTMF Tones Pengguna dapat menekan tombol angka (0-9, \*, #) saat panggilan berlangsung untuk mengirim sinyal DTMF (misal: untuk navigasi menu IVR). P1 (Penting)
FR-06 Call Timer Menampilkan durasi panggilan berjalan (format MM:SS) secara akurat sejak panggilan dijawab (confirmed). P1 (Penting)
FR-07 Call History (Log) Menyimpan riwayat panggilan lokal (Incoming, Outgoing, Missed) beserta waktu dan durasi selama sesi berlangsung. P2 (Opsional)

5. Kebutuhan Non-Fungsional (Non-Functional Requirements)

• Keamanan (Security): Aplikasi wajib berjalan di atas protokol HTTPS (kecuali localhost saat development) agar browser mengizinkan akses navigator.mediaDevices.getUserMedia (mikrofon). Koneksi SIP wajib menggunakan Secure WebSocket (wss://).
• Performa & State Management: Semua event dari JsSIP harus dibungkus menggunakan RxJS (BehaviorSubject / Observable) agar sinkron dengan Change Detection Angular tanpa membebani memori.
• Kompatibilitas Browser: Mendukung versi terbaru Google Chrome, Mozilla Firefox, dan Microsoft Edge.
• Penanganan Jaringan: Mampu menangani pemutusan koneksi sementara dengan mekanisme auto-reconnect WebSocket bawaan JsSIP dan dukungan server STUN/TURN untuk melewati NAT/Firewall.

6. Alur Pengguna Utama (User Flow)

1. Inisialisasi: Pengguna membuka halaman Softphone -> Aplikasi meminta izin akses mikrofon browser -> Pengguna login dengan kredensial SIP -> Status berubah menjadi Registered.
1. Melakukan Panggilan: Pengguna mengetik nomor ekstensi -> Klik tombol Call -> Status berubah menjadi Ringing... -> Lawan bicara mengangkat -> Status berubah menjadi In Call & timer berjalan -> Salah satu pihak menekan Hang Up -> Status kembali ke Registered.
1. Menerima Panggilan: Server mengirim invite SIP -> Nada dering berbunyi & muncul popup Incoming Call -> Pengguna klik Answer -> Komunikasi dua arah terhubung.

1. Arsitektur Teknis (High-Level)

• SipService (Singleton Service): Bertanggung jawab penuh atas siklus hidup JsSIP.UA, manajemen RTCSession, pemutaran stream <audio>, dan eksposur state melalui RxJS.
• DialerComponent (UI Component): Komponen presentasi berisi tombol angka, indikator status, kontrol mute/hold, dan binding ke SipService.
• STUN/TURN Configuration: Konfigurasi iceServers pada opsi panggilan JsSIP untuk memastikan audio tetap tembus saat digunakan di luar jaringan lokal (LAN).

8. Batasan & Risiko (Constraints & Risks)

• Browser Autoplay Policy: Browser memblokir pemutaran audio otomatis jika belum ada interaksi pengguna (klik). Mitigasi: Pastikan inisialisasi audio dipicu oleh aksi klik tombol oleh pengguna.
• Kualitas Jaringan Pengguna: Packet loss atau jitter tinggi dapat menyebabkan suara terputus-putus.
