# Bot muzyczny na Discorda

1. Zainstaluj Node.js 24 LTS z https://nodejs.org/
2. W https://discord.com/developers/applications wybierz New Application. W zakładce Bot pobierz token przez Reset Token. Zachowaj go dla siebie.
3. W OAuth2 → URL Generator wybierz bot oraz applications.commands. Zaznacz View Channels, Connect i Speak. Otwórz wygenerowany link i dodaj bota na serwer.
4. W Discordzie włącz Ustawienia → Zaawansowane → Tryb dewelopera. Kliknij prawym przyciskiem ikonę serwera i skopiuj jego ID.
5. Skopiuj konfiguracja.example.txt jako konfiguracja.txt. W konfiguracja.txt wpisz po znakach = token i ID serwera. Opcjonalnie wpisz klucz YouTube Data API v3 z https://console.cloud.google.com/ po włączeniu tej usługi.
6. W folderze z botem otwórz terminal i wykonaj npm.cmd ci. Dodaj do folderu muzyka swoje pliki MP3, WAV, FLAC, OGG, M4A lub OPUS. Uruchom Start.cmd lub wykonaj npm start i zostaw okno otwarte.
7. Wejdź na kanał głosowy. Wpisz /play i w polu tytul podaj np. Noc, jeśli masz plik Noc.mp3. Kolejne /play dodaje do kolejki. /skip pomija, /stop rozłącza.

Bot odtwarza lokalne pliki. Klucz YouTube pozwala dopasować nazwę pliku także do tytułu pierwszego wyniku wyszukiwania. Gdy kilka nazw pasuje, wpisz pełną nazwę bez rozszerzenia.


## Render

W panelu Render wybierz New → Web Service, podłącz repozytorium i wybierz gałąź main.
- Root Directory — bot-lokalny
- Runtime — Node
- Build Command — npm ci
- Start Command — node bot.cjs
- Health Check Path — /
- Environment — ustaw NODE_VERSION na 24.24.0, DISCORD_TOKEN i SERVER_ID. Opcjonalnie dodaj YOUTUBE_API_KEY.

Na Discordzie wybierz /play i opcję plik, aby wysłać nagranie. Opcja tytul przeszukuje folder muzyka na serwerze. Darmowy Web Service może zasnąć po 15 minutach bez ruchu przychodzącego. Otwórz adres usługi w przeglądarce, żeby ją obudzić.
