FROM mlan/asterisk:latest

# Timpa konfigurasi bawaan image dengan konfigurasi minimal untuk WebRTC.
# Entry script image akan menyalin file dari /usr/share/asterisk/config
# ke /etc/asterisk saat container pertama kali berjalan.
COPY asterisk-conf/http.conf /usr/share/asterisk/config/http.conf
COPY asterisk-conf/pjsip.conf /usr/share/asterisk/config/pjsip.conf
COPY asterisk-conf/extensions.conf /usr/share/asterisk/config/extensions.conf
