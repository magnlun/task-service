# Desktop-server (Django + Channels + Knox)

## Start (utveckling, macOS/Linux)
    python -m venv .venv && source .venv/bin/activate
    pip install -r requirements.txt
    python manage.py migrate
    python manage.py createsuperuser
    python manage.py runserver
    python manage.py test

## Protokoll
1. POST /api/login/ {"username","password"} -> token, expiry
2. Anslut till ws://localhost:8000/ws/ och skicka inom 10 s:
   {"type":"auth","id":"1","payload":{"token":"..."}}
3. Svaret auth.ok innehåller sessionExpiresAt och expiresIn (sekunder).
   Klienten räknar ned själv och varnar användaren. ping ger aktuell tid.
4. Utloggning: POST /api/logout/ med headern "Authorization: Token <token>".

Stängningskoder: 4400 felaktigt meddelande, 4401 ej autentiserad,
4402 session utgången, 4403 session återkallad.

Serverinitierat meddelande: realtime.push.send_to_user(user_id, "notice", {...})
(med in-memory-lagret endast från serverprocessen, inte från ett separat shell).

## Före produktion
- channels_redis och PostgreSQL
- TLS (wss/https), egen SECRET_KEY och ALLOWED_HOSTS
- Delad cache för inloggningens rate limit

## Tasks
Skicka {"type":"task.subscribe","id":"2","payload":{"taskId":"<uuid>"}}.
Ändringar kommer som task.updated. Endast tilldelad användare får prenumerera.
Inställningar: config/settings/dev.py (manage.py) och prod.py (asgi.py).

## Återkommande uppgifter
Skapa en Task series i admin. Förekomster beräknas vid behov; en Task-rad sparas
först när något ändras. Avboka med is_cancelled (en raderad rad återgår till standard).

- task.list {"start","end"}: ISO 8601 med tidszon, högst 366 dagar
- task.set_status {"status", "seriesId", "occurrenceAt"} eller {"status","taskId"}
- task.subscribe {"seriesId","occurrenceAt"} eller {"taskId"}

Ändra ansvarig eller datum för ett osparat tillfälle (python manage.py shell):
tasks.services.materialize(series, occurrence_at) och redigera sedan i admin.
(Med in-memory-lagret når shell-ändringar inte anslutna klienter.)

## Uppgiftsgrupper
Skapa en Task group i admin och lägg till medlemmar.
auth.ok innehåller även {"isAdmin"} (is_staff). Klienten visar adminverktygen bara för dem.
group.invited: {"groupId","name","invitedBy"}.
- group.subscribe / group.unsubscribe {"groupId"}
- task.list {"start","end","groupId"}
Notiser: group.task.created|updated|deleted, group.series.created|updated|deleted
och group.deleted. Payload: {"groupId","data","actor"}. Hämta om listan vid series-händelser.
`actor` är användarnamnet som gjorde ändringen (null om det inte skedde via API:t eller WebSocket,
t.ex. i admin), så att en klient kan hoppa över notisen till den som själv gjorde ändringen.

## Nyckelstil i WebSocket-JSON
Nycklar skickas som camelCase (taskId, occurrenceAt, replyTo, expiresIn).
Ändra med WS_KEY_CASE i config/settings/base.py: "camel", "pascal" eller "snake".
Pythonkoden använder alltid snake_case. Värden (t.ex. "in_progress") ändras inte.
Avser meddelanden över WebSocket; REST-svaren är oförändrade.

## Hämta uppgifter i en grupp (REST)
GET /api/groups/<id>/tasks/?start=<ISO>&end=<ISO> med "Authorization: Token <token>".
Återkommande uppgifter expanderas till förekomster i intervallet (standard: nu + 30 dagar,
högst 366 dagar). Uppgifter utan förfallodatum tas alltid med, sist. Endast medlemmar (annars 404).
Med &overdue=1 tas även enstaka uppgifter med, som inte är klara och förföll före start (flödesvyn i klienten).
Svar: {"start","end","tasks":[...]}, nycklar i samma stil som WebSocket. En förekomst har
seriesId och occurrenceAt, vilka identifierar den för t.ex. task.set_status.

## Medlemmar, skapa och ta bort (REST)
Alla anrop utom registrering kräver "Authorization: Token <token>". Nycklar i camelCase.
- POST /api/register/ {"username","password","email"}: skapar konto (201) {"username","needsConfirmation","email"}.
  Med needsConfirmation mejlas en länk, och kontot kan logga in först när den öppnats (se nedan).
  Stängs av med ALLOW_REGISTRATION = False. Lösenord valideras av Djangos regler.
- GET /api/groups/<id>/members/: medlemmar.
- POST /api/groups/<id>/members/ {"username"}: bjud in (läggs till direkt, ingen
  acceptering). Användarnamnet är inte skiftlägeskänsligt. Högst 30 per timme och användare
  (add_member i DEFAULT_THROTTLE_RATES). Den inbjudna får WebSocket-meddelandet group.invited.
- DELETE /api/groups/<id>/members/me/: lämna gruppen. Sista medlemmen får 409.
  Uppgifter man var ansvarig för i gruppen blir utan ansvarig.
- DELETE /api/groups/<id>/: ta bort gruppen med uppgifter och serier. Endast när man är
  ensam medlem (annars 409, lämna istället).
- POST /api/groups/<id>/tasks/ {"title","dueDate","repeat","assignee"}: skapa uppgift.
  repeat = none|daily|weekly|monthly|yearly (kräver dueDate, skapar då en serie).
  assignee: medlemmens användarnamn; utelämnad eller null = ingen ansvarig.
Admin kan fortfarande ta bort den sista medlemmen; regeln gäller bara API:t.

## Kryssa av uppgifter och ansvariga
- PATCH /api/groups/<id>/tasks/<task id>/ med något av {"status": "todo"|"done",
  "assignee": <användarnamn>|null, "dueDate": <ISO 8601 med tidszon>|null}: alla medlemmar i
  gruppen får ändra alla uppgifter i den. För en förekomst av en återkommande uppgift,
  skicka även seriesId och occurrenceAt (finns i uppgiftslistan). Ändringen gäller då bara den
  förekomsten, och dess dueDate kan flyttas men inte tas bort.
- Varje uppgift har "assignee" (användarnamn eller null) och "rrule" (regeln för en återkommande uppgift, annars null).
- Bara gruppens medlemmar kan vara ansvariga: API:t kontrollerar det, admin validerar det,
  och den som slutar vara medlem (lämnar, tas bort i admin) blir ansvarig för ingenting.
- Det finns inget endpoint som listar alla användare, bara GET /api/groups/<id>/members/
  för gruppens egna medlemmar. (POST .../members/ bekräftar dock om ett visst
  användarnamn finns, vilket behövs för att bjuda in. /admin/ visar alla för administratörer.)
- WebSocket-meddelandet task.set_status är oförändrat och kräver fortfarande att man är ansvarig.

## Bekräfta e-postadress
Styrs av REQUIRE_EMAIL_CONFIRMATION (miljövariabel, standard true; kräver fungerande e-post).
Koden finns i realtime/confirmation.py.
- Nya konton (registrering, och första inloggningen med Microsoft) får email_confirmed = False och kan inte
  logga in förrän länken i mejlet öppnats. POST /api/login/ ger då 403 {"code":"email_unconfirmed"}, och
  /api/login/<provider>/ ger {"needsConfirmation": true, "email"} (och mejlar länken igen).
- Länken: {SITE_URL}/confirm-email/<uid>/<token>, gäller EMAIL_CONFIRMATION_TIMEOUT (ett dygn) och en gång.
  POST /api/confirm-email/ {"uid","token"} ger för ett nytt konto {"kind":"signup","token","expiry","username"}
  (inloggad direkt), och för en ny adress {"kind":"change","email"}.
- POST /api/confirm-email/resend/ {"username","password"} -> 204: mejlar länken igen (5 per timme).
- Byte av e-post (PATCH /api/account/) sparas som pendingEmail och används först när länken till den nya
  adressen öppnats. Den nuvarande adressen igen avbryter bytet. "" (ingen adress) kräver ingen länk.
- Ett obekräftat konto som är äldre än ett dygn och aldrig loggat in tas bort vid nästa registrering, så att
  användarnamnet och adressen blir lediga.
- Återställt lösenord bekräftar också adressen (länken gick ju dit). Obekräftade konton kan inte bjudas in i grupper.
- Användare som skapas i admin, shell eller med createsuperuser, och alla som fanns före migrering 0003, räknas
  som bekräftade.

## Logga in med Google
Som Microsoft: knappen öppnar Googles inloggning i ett popup-fönster (OpenID Connect, response_type=id_token
med nonce), och ID-token skickas till POST /api/login/google/. Servern kontrollerar signatur, mottagare,
utfärdare och ålder (realtime/google.py). Nya konton bekräftar e-postadressen som alla andra.
Uppsättning i Google Cloud Console (APIs & Services > Credentials):
- Skapa ett OAuth-klient-ID av typen "Web application".
- Authorized JavaScript origins: sidans adress, t.ex. https://tasks.example.com (lokalt http://localhost).
- Authorized redirect URIs: <adressen>/google-callback.html.
- Sätt klient-ID:t i GOOGLE_CLIENT_ID (servern) och som byggargument VITE_GOOGLE_CLIENT_ID (klienten;
  docker-compose.yml tar det från GOOGLE_CLIENT_ID). Tomt = ingen Google-knapp.
- GOOGLE_ALLOWED_DOMAINS (valfritt): kommaseparerade Workspace-domäner som får logga in. Tomt = alla konton.

## Inloggning med en adress som redan har ett konto
Ger Microsoft eller Google (eller användaren, efter needsEmail) en adress som ett konto redan har, kopplas
inloggningen inte bara på adressen (Microsofts adress är inte verifierad). /api/login/<provider>/ och
/api/login/external/email/ svarar då {"needsLink": true, "provider", "email", "pending"}. Klienten ber användaren
logga in på kontot och skickar sedan POST /api/account/identities/<provider>/ {"pending"} med den nya sessionen.
pending är signerad och gäller i 15 minuter.

## Deluppgifter (REST)
Varje uppgift har "subtasks": [{"id","title","done","assignee"}] i ordning. Alla medlemmar i gruppen får ändra dem.
- POST /api/groups/<id>/tasks/<task id>/subtasks/ {"title"}: lägg till sist (högst 100 per uppgift).
  För en förekomst av en återkommande uppgift, skicka även seriesId och occurrenceAt. Förekomsten sparas
  då och behåller sitt id. Deluppgifter hör till den förekomsten, inte till serien.
- PATCH /api/groups/<id>/tasks/<task id>/subtasks/<subtask id>/ {"title"?, "done"?, "assignee"?}
  assignee: en medlems användarnamn eller null. Den som lämnar gruppen blir ansvarig för ingen deluppgift.
  Den ansvarige för en deluppgift ser uppgiften i sin egen lista (task.list utan groupId) och får prenumerera
  på den, men bara uppgiftens ansvarige kan kryssa av själva uppgiften med task.set_status.
- DELETE samma adress tar bort den.
Alla tre svarar med hela uppgiften, och andra medlemmar får group.task.updated.
Uppgiftens egen status ändras inte när alla deluppgifter är klara.
Deluppgifterna följer med när en serie flyttas eller delas, och när en uppgift görs återkommande.

## MCP-server (för AI-klienter)
POST /mcp/ talar Model Context Protocol (Streamable HTTP, tillståndslös: ett JSON-RPC-meddelande per anrop och
svar som vanlig JSON, ingen SSE). Koden finns i mcpserver/. Allt en inloggad användare kan göra i appen finns som
verktyg: grupper och medlemmar, uppgifter (även förekomster av återkommande), deluppgifter, inställningar och konto.
Varje verktyg anropar samma REST-vy som appen, som samma användare, så behörigheter, validering, throttling,
notiser till andra medlemmar och `actor` blir desamma. Inloggning, registrering, lösenord, e-postbekräftelse och
koppling av Microsoft/Google finns inte: de kräver en person i en webbläsare.
- Inloggning (mcpserver/oauth.py): OAuth 2.1 med PKCE enligt MCP-specifikationen. Klienten behöver bara adressen:
  `claude mcp add --transport http uppgifter https://<domän>/mcp`. Utan token svarar /mcp 401 med en länk till
  /.well-known/oauth-protected-resource/mcp, som pekar på /.well-known/oauth-authorization-server. Klienten
  registrerar sig själv (POST /api/oauth/register/, RFC 7591, bara publika klienter) och öppnar webbläsaren på
  appens sida /authorize. Där loggar användaren in precis som i appen (lösenord, Microsoft, Google) och godkänner
  klienten. Sidan hämtar och godkänner via GET/POST /api/oauth/authorize/ (med appens token), och webbläsaren går
  tillbaka till klienten med en kod som byts mot en token på POST /api/oauth/token/.
- Token är en vanlig session, som en enhet: följer användarens sessionslängd, förnyas när den används och avslutas
  med "logga ut överallt". Ingen refresh token: när den har gått ut loggar klienten in igen (ett klick om man
  fortfarande är inloggad i appen). Kräver att SITE_URL är adressen användarna öppnar appen på (i utveckling
  t.ex. http://localhost:5173, där Vite skickar /mcp och /.well-known/oauth-* vidare).
- Utan webbläsare: `python manage.py mcp_token <användarnamn>` skriver ut en token, som skickas som
  `Authorization: Bearer <token>` (eller `Token <token>`).
- Caddyfile skickar /mcp* och /.well-known/oauth-* till servern. Registrerade klienter syns i admin.
- Anrop med en Origin-header godtas bara från SITE_URL och CSRF_TRUSTED_ORIGINS (skydd mot DNS rebinding).
