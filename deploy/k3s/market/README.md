# Próba LAN i przełączenie Market

Chart instalowany ręcznie, domyślnie pusty, poza automatycznym wdrożeniem. Osobne Deploymenty Vue i Market korzystają z jednego originu LAN.
Nginx kieruje pięć dokładnych ścieżek do Market, inne ścieżki obsługuje z dysku. ServiceLB i NetworkPolicy ograniczają źródła do zakresów LAN podanych przez operatora. Właściwe values, sekrety, klasy wolumenów i prywatne adresy przechowuj w repozytorium wdrożeniowym operatora.
Web API pozostaje za prywatnym Service. Opcjonalny Cargo wymaga osobnego istniejącego Service. Ten chart nie instaluje nic w dedyku.

## Przygotowanie obrazów i danych

1. W checkoutach produktu z tego samego manifestu wydania porównaj SHA-256 archiwum Vue i paczki Market z manifestem.
   Zbuduj obraz Market z katalogu `market-api/`. Do pustego katalogu budowy Vue skopiuj
   `Dockerfile.web` i archiwum `companion-web.tar.gz` (index.html w korzeniu).
   Zbuduj obraz poleceniem `docker build -f Dockerfile.web .`. Dla obu obrazów wybierz platformę węzłów,
   nadaj tag, opublikuj w rejestrze dostępnym dla klastra i odczytaj registry manifest digest. Chart wymaga obu referencji z `@sha256:`.
1. Odnotuj stare wejście LAN, proces/usługę zbierającą historię i dokładną ścieżkę DB z jej konfiguracji.
   Starszy Vite bez `MOTORTOWN_HISTORY_DB` wybiera plik według skrótu `MOTORTOWN_SERVER_ID` lub URL Web API.
   Dla Vite wybierz publiczne, stabilne ID tego świata zapisane drukowalnym ASCII. Dla bazy już powiązanej zachowaj dokładną oryginalną wartość jawnego ID. Gdy stary Market wyliczał klucz z URL, wpisanie publicznego skrótu jako ID zmienia klucz bazy. Przerwij migrację przy rozbieżności zamiast usuwać tabelę tożsamości. Zweryfikuj, że stary i nowy backend czytają ten sam dedyk.
1. Potwierdź adres i etykiety poda oficjalnego API na porcie 8080, a przy pełnym teście także prywatnego Cargo na porcie 8000.
   Brak źródła blokuje próbę jego danych. Gotowość Market umożliwia odczyt statusu również podczas awarii źródła.
1. W przeznaczonym dla aplikacji namespace wybierz osobną nazwę releasu, nowy claim i wolny wysoki port TCP dla ServiceLB.
   Potwierdź wolny port na węzłach oraz brak przekierowań WAN. Węzeł z lokalnym endpointem web obsłuży ruch pod tym portem
   (`externalTrafficPolicy: Local`). Wybierz jego adres LAN lub skieruj na niego prywatny rekord DNS.
   Sprawdź z telefonu dostęp LAN, a spoza LAN odmowę połączenia. Jeśli NAT maskuje nieuprawnionych klientów adresem LAN,
   zatrzymaj publikację do naprawy trasowania.
1. Przygotuj w namespace Secret `motortown-market` z jednym polem `api-key`, z istniejącego bezpiecznego źródła operatora.
   Przekazywanie klucza przez pliki tymczasowe, linię poleceń, values oraz bundel JS jest zbędne.
   Dla prywatnego rejestru podaj istniejący pull secret w `imagePullSecrets` zgodnie z polityką klastra.

Dalsze polecenia wykonuje operator w oknie testowym, z katalogu tego runbooka.
Ustaw zmienne `CTX`, `NS` i `REL` (np. `market-shadow`), a lokalne `candidate.yaml` przygotuj według poniższego wzoru.
Dla widoku w EXE lub na telefonie pobierającego Market z obcego originu dopisz dokładny origin klienta do `allowedOrigins` (EXE: `http://127.0.0.1:33331`, telefon: origin PC wyświetlony w QR).

```yaml
enabled: true
lanPort: 33343
lanCIDRs: ["192.0.2.0/24"] # Zakres dokumentacyjny, zastąp własnym LAN.
sources:
  namespace: game-example
  official:
    service: web-api
    labels: {app: game-server}
  cargo:
    service: cargo-api
    labels: {app: cargo-reader}
serverId: ID_TEGO_SWIATA
marketImage: REJESTR/market@sha256:DIGEST_MARKET
webImage: REJESTR/companion-web@sha256:DIGEST_WEB
cargo: false
writer: true
allowedOrigins: []
```

```sh
helm template "$REL" chart -n "$NS" -f candidate.yaml > rendered.yaml
# Uzupełnij history-claim.yaml o klasę storage i zasady backupu klastra.
kubectl --context "$CTX" -n "$NS" create -f history-claim.yaml
# Po przygotowaniu Secret oraz portu LAN
helm upgrade --install "$REL" chart --kube-context "$CTX" -n "$NS" -f candidate.yaml --wait
```

## Porównanie w tym samym oknie UTC

`./compare.sh "$OLD_ORIGIN" "$CANDIDATE_ORIGIN" "$EVIDENCE_DIR" "$SERVER_ID" official` (lub `full`) wykonuje równoległe GET-y statusu, danych, regionów, kierowców i historii.
Trzeci argument wskazuje istniejący katalog, czwarty oczekiwane **publiczne** ID z kontraktu (dla dotychczasowego nie-ASCII to skrót). Wyniki w prywatnym nowym podkatalogu zawierają czas, HTTP i nieprzetworzone odpowiedzi.
Stary backend może nie mieć statusu. Skrypt porównuje publiczne ID z oczekiwanym, o ile źródło publikuje status. Zapisuje różnice zbiorów zamówień, POI, pojazdów AI i wspólne okno wykresów. Zmiany między znacznikami czasu interpretuj z zapisanymi próbkami.
Zachowaj próbki poza Git, mogą zawierać dane graczy. Niezgodne capabilities, różnice POI, rozłączne okna historii lub rozjazd próbek ponad `MAX_SKEW_SECONDS` (domyślnie 65) kończą porównanie błędem. Różnice dynamicznych zamówień i AI podlegają ocenie względem zdarzeń w grze. Zbierz serię przed i po rzeczywistej dostawie, przy tej samej wersji świata i w tym samym trybie źródeł.

| Próba                      | Warunek odbioru                                                                                                                                                                                         |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Oficjalne API, cargo=false | Status pokazuje funkcje osobno. Kategoria Pallet zachowuje zakres. Zlecenia i stany zgadzają się dla tych samych ID i obserwacji.                                                                       |
| Pełne źródła               | Wykonaj upgrade tej samej próby z cargo=true. Porównaj produkcję, trasy i raport FL1 wg GUID firmy + ID pojazdu. Dwie firmy z tym samym numerem nie mieszają próbek.                                    |
| Dostawa → wykres           | Zapisz UTC, zamówienie, POI, ładunek, ilość i stan przed/po. Porównaj źródło, odczyt Market, punkt historii i gotowość linii na mapie. Historia shadow narasta od startu.                               |
| Odłączenie Cargo           | Wróć do cargo=false wyłącznie w próbie. Oficjalne dane pozostają. Brak obserwacji ma lukę i czas ostatniej próbki.                                                                                      |
| Uprawnienia                | GET do /cargo/production, /backend/lua i administracyjnych ścieżek Web API przez host testowy daje 404. POST do /api/market/status daje 405. Użyj GET do odczytu stanu uprawnień w środowisku testowym. |
| GPS i klient               | Na testowym Windows sprawdź start offline, instalację/aktualizację/usunięcie integracji i waypoint z telefonu. Zweryfikuj podział danych po zmianie serwera oraz Santa’s Cabin.                         |
| Trwałość                   | Zapisz wersje i stan historii, zrestartuj wyłącznie kolektor testowy, zamknij wszystkie przeglądarki; po kolejnym interwale potwierdź przyrost próbek.                                                  |

Jeżeli wymagane są akcje resume/auto-repair albo wymiana prod/dev, użyj odrębnego dedyka z kopią świata i osobnym runtime.
Porównanie odczytów działającego dedyka nie wymaga wymiany jego modów. Niedostępny przypadek oznacz jako niezweryfikowany.

## Przełączenie kolektora i wejścia LAN

1. Zapisz konfigurację pierwotnego ingressu lub DNS/proxy oraz TTL. Wybierz kanoniczny adres, odnotuj jego port i poprzedni upstream.
   Przygotuj drugi release w tym samym namespace z inną nazwą, wolnym portem i nowym pustym claimem. W kopii history-claim.yaml ustaw nazwę na `<nazwa-releasu>-history`, wymaganą przez chart.
   Zainstaluj z `--set writer=false`. Powstanie pod transferowy z montowaniem DB; operator ma 24 h na transfer.
   Zachowaj pliki values i wersje chartów starego i nowego wejścia. Próbną instancję można zatrzymać niezależnie.
1. Zatrzymaj poprzedni proces Vite/Market i jego automatyczny restart. Potwierdź PID/stan usługi, brak otwartych uchwytów DB i brak drugiego właściciela claimu.
   `./snapshot-history.sh "$OLD_DB" "$EVIDENCE_DIR"` zapisze samodzielny obraz SQLite z zatwierdzonym WAL, sumę SHA-256 i zakresy rekordów.
   Zachowaj go na oddzielnym nośniku oraz odnotuj godzinę zatrzymania.
1. `./history-volume.sh "$CTX" "$NS" "$PROD_REL" import "$SNAPSHOT_DIR"` weryfikuje sumę, schemat i powiązanie ze światem na podstawie `market_identity.server_key`. Dla dotychczasowej bazy Vite bez tej tabeli najpierw potwierdź jej pochodzenie w ustawieniach starego kolektora, dopiero wtedy wybierz jawne `import-legacy`. Oba tryby wymagają wolnej nazwy pliku docelowego.
   Zostaw poprzedni plik DB na miejscu jako punkt odzysku. Włącz nowy kolektor przez
   `helm upgrade "$PROD_REL" chart --kube-context "$CTX" -n "$NS" -f production.yaml --set writer=true --wait`.
   Sprawdź odczyt historycznego przedziału oraz pierwszą nową próbkę dla zapisanego ID świata. Retencja istniejącej bazy wynosi 24 h.
1. W konfiguracji wejścia LAN zmień upstream kanonicznego hosta/proxy na port ServiceLB produkcji na węźle z endpointem web.
   Gdy dotychczasowe wejście to DNS i port klienta, zachowaj numer portu w konfiguracji ServiceLB i skieruj rekord na właściwy węzeł.
   Dla klienta z jawnym URL zaktualizuj profil serwera. Potwierdź z desktopu i telefonu kanoniczny origin, obecność starszych
   i nowych próbek oraz brak drugiego pisarza. Po przeniesieniu poda web na inny węzeł zaktualizuj upstream/DNS.

## Rollback z zachowaniem próbek po przełączeniu

1. Wprowadź `--set writer=false` przez ten sam Helm upgrade z aktualnymi produkcyjnymi values. Poczekaj na zakończenie poda Market i gotowy pod transferowy.
   `./history-volume.sh "$CTX" "$NS" "$PROD_REL" export "$NEW_SNAPSHOT_DIR"` tworzy nowy katalog z aktualną bazą i sumą kontrolną.
1. Na hoście starego kolektora skopiuj komplet do nowego prywatnego katalogu, sprawdź `shasum -a 256 -c SHA256SUMS`
   i `sqlite3 -readonly market.sqlite 'PRAGMA integrity_check'`. Wykonaj odczyt tabeli `frames` starą wersją. Nowa tabela `market_identity` jest dodatkowa. Przy bazie legacy bez tego pola potwierdzenie świata pochodzi z konfiguracji poprzedniego pisarza.
   Skieruj zatrzymany stary kolektor przez `MOTORTOWN_HISTORY_DB` na ten **nowy plik**.
   Zachowaj nazwę świata i konfigurację źródeł. Starszy plik i ewentualne pliki -wal/-shm pozostają razem pod starą nazwą.
1. Uruchom poprzedniego pisarza, potwierdź rekordy sprzed i po przełączeniu oraz nowe obserwacje. Przywróć poprzedni ingress/proxy i DNS.
   W przypadku błędu walidacji zachowaj obie kopie i wyłączonych pisarzy do uzgodnienia, który snapshot można odtworzyć.
   Usunięcie releasu Helm nie usuwa zewnętrznego claimu. Zachowaj go przez odbiór.

## Późniejsze wdrożenie paczki dedyka

Próba Market powyżej wykorzystuje odczyty istniejącego dedyka. Poniższe przygotowanie dotyczy osobnego przyszłego okna integracji.
Wersję obrazu Market można odtworzyć z `market-api.tar.gz` (Dockerfile i kod), a Vue przez `npm ci && npm run build:static` w katalogu
`frontend/` produktu. Manifest wydania wiąże oba archiwa oraz `dedicated-prod.zip` i `dedicated-dev.zip` z wersjami i sumami.

1. Na stacji operatora pobierz kompletny zestaw zatwierdzonego wydania, potwierdź przypięty digest jego manifestu niezależnie od pobranych plików.
   W checkoutcie produktu wykonaj `python3 release/manifest.py verify "$RELEASE_DIR"`.
   W katalogu tego runbooka wykonaj `./stage-dedicated.sh "$RELEASE_DIR" "$MANIFEST_SHA256" prod "$NEW_DIR"`.
   Skrypt lokalny wymaga wolnej nazwy katalogu, sprawdza smak, wersję, protokół Cargo, SHA archiwum i sumę każdego pliku.
   Dla dedyka testowego podaj `dev` z nowym katalogiem i oddzielnym światem.
1. Przygotuj czysty runtime gry na osobnym wolumenie. Zachowaj zgodną wersję legalnej instalacji gry i Wine.
   Przenieś `$NEW_DIR` do osobnego, wersjonowanego wolumenu pakietu. Zamontuj go w podzie gry pod `/integration` tylko do odczytu.
   Na zatrzymanej kopii serwera zamontuj z tego wolumenu całe `Win64/ue4ss` i plik `Win64/dwmapi.dll` przez subPath w
   `/runtime/server/MotorTown/Binaries/Win64/`, również tylko do odczytu w prod.
   Dev wymaga osobnego zapisywalnego katalogu modów zgodnie z README jego paczki.
   Dane gry, `/runtime/production-export` i prywatne `/runtime/fleet-checkpoints` mają oddzielne zapisywalne ścieżki.
1. W specyfikacji przyszłego poda używającego starszego instalatora usuń montowanie `/exporter`, wolumen starszej ConfigMap eksportera i
   blok startowy od `mods=...` przez instalację `watcher.lua` i tworzenie `ProductionExportReload/enabled.txt`.
   Wyłącz kopiowanie luźnych DLL przez `cp -u ./*.dll`. Wznów uruchamianie gry z czystej instalacji z jej wymaganymi DLL.
   Zachowaj konfigurację Wine z override `dwmapi=n,b`, walidację konfiguracji i świata, parametry gry, readiness oraz czas zakończenia.
   Ustaw w poleceniu gry `exec python3 /integration/checkpoint-entrypoint.py wine ...` z argumentami z przypiętego Deployment.
   Nie przenoś z poprzedniego runtime plików reload-request, selektorów DLL, starego katalogu ue4ss, skryptów przeładowania i usług portu 5001.
   W prod prywatna obsługa operatora ma oddzielne flagi `MT_ENABLE_RESUME` i `MT_ENABLE_AUTO_REPAIR`, obie domyślnie wyłączone.
1. W prywatnym podzie Cargo zastąp źródło kodu z starszej ConfigMap montowaniem `cargo-api/` z tej samej wersji pakietu.
   Uruchom `python3 -B /integration/cargo-api/cargo_http.py` z `MT_CARGO_BIND=0.0.0.0` i `MT_WEB_API_URL` wskazującym na **ten sam izolowany** Web API.
   W values próbnego Market `sources.namespace`, `sources.official.service`, `sources.official.labels`,
   `sources.cargo.service` i `sources.cargo.labels` wskazują usługi i selektory tych dwóch podów.
   Ustaw wszystkie wartości w jednym pliku (przy dziedziczeniu dodatkowy klucz domyślnej mapy Helm można usunąć ustawiając go na null).
   W namespace źródeł dopuść ruch przychodzący z poda danego releasu Market wyłącznie do właściwych prywatnych portów.
   Oficjalny pod pozostaje na 8080, Cargo na 8000. Test obu wariantów przeciwko temu samemu światu wymaga tego samego zestawu źródeł.
   Pod otrzymuje wyłącznie swój katalog kodu, widok eksportu pod `/production` read-only oraz wymagany plik konfiguracji
   pod `/config/DedicatedServerConfig.json` read-only. Jego Service ClusterIP na porcie 8000 udostępnij wyłącznie Market tej instancji.
1. Przed podłączeniem graczy sprawdź start dedyka bez Market, wartości z prywatnego Cargo API, brak watcherów i reloadu w paczce prod
   oraz osobno obsługę obu typów reloadu na odizolowanym dedyku dev. Odbiór wymaga wykonania w rzeczywistym środowisku testowym.
   Powrót wdrażaj przez poprzedni przypięty wolumen pakietu i zgodną specyfikację poda w oknie restartu. Zachowaj świat i checkpointy z procedury backupu.
