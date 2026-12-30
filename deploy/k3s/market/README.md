# Próba LAN i przełączenie Market

Sprawdzono tylko `helm template` z przykładowymi wartościami (30.12.2026). Pozostałych poleceń i kroków nie uruchomiono.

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
