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
group.created: {"groupId","name"}, till skaparens alla öppna appar.
group.left: {"groupId"}, till alla öppna appar hos den som lämnat gruppen eller tagits bort ur den.
- group.subscribe / group.unsubscribe {"groupId"}
- task.list {"start","end","groupId"}
Notiser: group.task.created|updated|deleted, group.series.created|updated|deleted
group.updated (bytt namn, data {"id","name"}) och group.deleted. group.updated och group.deleted går till alla medlemmars öppna appar, även utan group.subscribe. Payload: {"groupId","data","actor"}. Hämta om listan vid series-händelser.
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
- PATCH /api/groups/<id>/ {"name"}: byt namn på gruppen (högst 200 tecken). Alla medlemmar får, och de får group.updated.
- DELETE /api/groups/<id>/: ta bort gruppen med uppgifter och serier. Endast när man är
  ensam medlem (annars 409, lämna istället).
- POST /api/groups/<id>/tasks/ {"title","dueDate","repeat","assignee"}: skapa uppgift.
  repeat = none|daily|weekly|monthly|yearly (kräver dueDate, skapar då en serie).
  assignee: medlemmens användarnamn; utelämnad eller null = ingen ansvarig.
Admin kan fortfarande ta bort den sista medlemmen; regeln gäller bara API:t.

## Ta bort konto (REST)
DELETE /api/account/ {"password"} -> 204, eller {"username"} för ett konto utan lösenord (bara Microsoft/Google).
Kontot tas bort för gott och alla sessioner loggas ut. Grupper där användaren är ensam medlem tas bort med
uppgifter och serier. Övriga grupper lämnas, och uppgifter man var ansvarig för där blir utan ansvarig.
Högst 5 försök per minut (delas med lösenordsbytet).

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
med nonce; i en installerad app i samma fönster, eftersom popup-fönster inte fungerar där på iPhone), och ID-token skickas till POST /api/login/google/. Servern kontrollerar signatur, mottagare,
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

## Notiser till installerade appar (web push)
Kommer fram även när appen är stängd. På iPhone krävs iOS 16.4, https och att appen lagts till på hemskärmen.
Koden finns i realtime/webpush.py. Mottagare är de som har klockan på för gruppen, utom den som gjorde ändringen.
Inbjudningar skickas alltid.
- Skapa en nyckel: python manage.py vapid_key. Lägg raden i .env (VAPID_PRIVATE_KEY). Tom = avstängt.
  Byts nyckeln måste alla slå på notiserna igen.
- VAPID_SUBJECT (valfritt): kontaktadress för Apple och Google, https://... eller mailto:... Standard: SITE_URL,
  eller DEFAULT_FROM_EMAIL om den inte är en publik https-adress. Apple nekar alla notiser om adressen är ogiltig.
- GET /api/push/ -> {"publicKey"}, null om avstängt.
- POST /api/push/ {"endpoint","keys":{"p256dh","auth"}} -> 204: slå på för enheten. DELETE {"endpoint"} -> 204: slå av.
- POST /api/push/test/ {"endpoint"} -> 204: testnotis till den egna enheten, eller 400 med orsaken i detail.
  Finns som knapp under Inställningar. Fel syns också i serverns logg.
- Utloggning och lösenordsbyte slår av notiserna. En session som bara går ut gör det inte.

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

## Testa på PythonAnywhere (med klienten på Netlify)
ASGI-stödet där är i beta och Daphne avråds, så servern körs med Uvicorn (dependency-gruppen pythonanywhere).
Inställningar: config/settings/pythonanywhere.py (som prod, men SQLite). Docker-uppsättningen påverkas inte.

I en Bash-konsol på PythonAnywhere, efter att ha skapat en API-token under Account:

    git clone -b pythonanywhere <repots adress> ~/task-service
    cd ~/task-service/server
    pip install --user --upgrade uv pythonanywhere
    export UV_PROJECT_ENVIRONMENT=~/.virtualenvs/tasks
    uv sync --locked --no-dev --no-install-project --group pythonanywhere --no-cache
    cp .env.pythonanywhere.example .env    # fyll i värdena
    set -a; source .env; set +a            # manage.py läser inte .env själv
    ~/.virtualenvs/tasks/bin/python manage.py migrate
    ~/.virtualenvs/tasks/bin/python manage.py createsuperuser
    pa website create --domain $USER.pythonanywhere.com --command "$HOME/.virtualenvs/tasks/bin/uvicorn --app-dir $HOME/task-service/server --env-file $HOME/task-service/server/.env --uds \${DOMAIN_SOCKET} config.asgi:application"

- Saknas Python 3.14 försöker uv ladda ned den.
- EU-konton har adressen <användare>.eu.pythonanywhere.com.
- Efter en ändring: git pull, uv sync och migrate som ovan, sedan pa website reload --domain <adressen>.
- Loggar: /var/log/<adressen>.error.log och .server.log.
- Kör bara en process (inget --workers): in-memory-lagret fungerar inte över flera.
- Admin fungerar på PythonAnywhere-adressen men saknar formatering, eftersom statiska filer inte serveras.

Testa WebSocket först, i webbläsarens konsol. Utan token ska den öppnas och stängas med kod 4401 efter 10 s:

    const ws = new WebSocket("wss://<adressen>/ws/"); ws.onopen = () => console.log("öppen"); ws.onclose = (e) => console.log(e.code)

Klienten: byt YOURUSERNAME i netlify.toml (två ställen), pusha och koppla grenen till en sajt på Netlify.
Sätt SITE_URL i .env till sajtens adress och ladda om servern.
