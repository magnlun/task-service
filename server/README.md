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
- POST /api/register/ {"username","password","email"}: skapar konto (201), logga sedan in.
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
