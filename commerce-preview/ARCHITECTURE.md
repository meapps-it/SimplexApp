# SimplexApp Commerce

L’applicazione separata in questa cartella si compila con `npm ci && npm run build`. Vite scrive in `dist/`. Il sito attuale e il catalogo Vanity & Glamour hanno percorsi e backend indipendenti.

## Ambiente di prova

1. Crea un progetto Supabase dedicato in UE e applica la migrazione in `supabase/migrations/`.
2. In Auth abilita email e conferma email. Imposta almeno 12 caratteri per le password, un SMTP di prova e gli URL di reindirizzamento del gestionale e della vetrina. Per vetrine con indirizzo dinamico usa un pattern di redirect limitato all’host di staging e verifica che preservi `?negozio=...`.
3. Imposta `VITE_COMMERCE_URL` e `VITE_COMMERCE_PUBLISHABLE_KEY` prima della build oppure sostituisci `dist/commerce-config.json` nel deploy con `{"url":"https://PROJECT.supabase.co","publishableKey":"..."}`. Il JSON è pubblico e accetta solo la chiave pubblicabile. I link email con PKCE si aprono nello stesso browser da cui sono stati richiesti.
4. Verifica registrazione, conferma, recupero, vetrina, ordine cliente e aggiornamento dal gestionale su due account distinti. Usa dati fittizi fino al collaudo.

## Dati e ordini

Il proprietario autenticato gestisce solo i propri negozi. Le chiavi esterne composte impediscono riferimenti tra negozi e le policy RLS limitano le letture e le scritture private. Il catalogo pubblico usa una funzione con campi espliciti e mostra soltanto prodotti pubblicati. Copertine e foto dei prodotti vengono caricate nel bucket privato `commerce-images`. La vetrina richiede URL firmati soltanto per immagini di contenuti pubblicati. I prodotti esistenti possono ancora mostrare il loro URL HTTPS.

Il cliente accede con un link email prima di inviare l’ordine. Il database ricava l’email da Auth, usa prezzi e disponibilità del server e registra ordine, righe e scorte in una transazione. La quantità disponibile viene decrementata per le varianti e ripristinata all’annullamento. I prodotti senza varianti non hanno scorte gestite. Il pagamento e la consegna si concordano con il commerciante. Il limite base è cinque ordini per cliente e negozio ogni 24 ore. Verifica limiti Auth, protezione antiabuso, backup e ripristino prima di usare dati reali.

## Abbonamenti Stripe

La tabella `subscriptions` riserva gli identificativi Stripe e lo stato per ciascun negozio. Il gestionale può leggere lo stato. L’attivazione richiede la scelta del prezzo, Checkout in modalità abbonamento, Customer Portal e un webhook server che verifichi la firma, elabori gli eventi una volta sola e sincronizzi il record con Stripe. Segreti Stripe e credenziali Supabase privilegiate devono risiedere solo nel backend. Le sottoscrizioni della piattaforma e i pagamenti degli ordini dei singoli negozi sono flussi separati.

## Test

`npm test` nella cartella commerce esegue la migrazione su PostgreSQL locale tramite PGlite e verifica l’isolamento tra commercianti, le letture pubbliche, il checkout, l’integrità dei prezzi e il ripristino delle scorte. Il test locale simula i claim Auth, quindi consegna email e login effettivo richiedono il progetto di prova.

## Super Admin e pubblicazione

La homepage pubblica rimanda al Super Admin Commerce e all’amministrazione delle app. Il Super Admin usa l’account del gestionale e controlla la lista privata `commerce_private.super_admins` a ogni richiesta. Per abilitare un amministratore, inserire dal database il suo ID Auth verificato. Il pannello cerca i negozi, mostra lo stato della vetrina e dell’abbonamento e può sospendere o riabilitare una vetrina. Una vetrina riabilitata resta in bozza finché il titolare la ripubblica. Prodotti, clienti e ordini rimangono nel gestionale del titolare.

Da questa directory, eseguire `npm test && npm run build && node build-home-release.mjs ..`. La configurazione pubblica del database in `commerce/commerce-config.json` rimane quella del checkout di destinazione. Applicare prima le migrazioni Commerce mancanti al progetto dedicato e verificare accesso, catalogo e gestionale prima di aggiornare `main`.

## Checkout Pro in sandbox

`supabase/functions/commerce-test-checkout/index.ts` usa il secret `STRIPE_TEST_SECRET_KEY` del progetto Commerce e il prezzo di test da 19 euro al mese. La funzione controlla la sessione Supabase, il ruolo Super Admin e la proprietà del negozio, poi crea una sessione Stripe di prova senza calcolo automatico dell’IVA. Il pulsante è disponibile nel Super Admin per i negozi attivi di proprietà dell’amministratore. Questo flusso serve a collaudare il checkout. L’attivazione del piano e l’aggiornamento dell’abbonamento richiedono ancora un webhook Stripe.

Il webhook `commerce-test-stripe-webhook` richiede il secret `STRIPE_TEST_WEBHOOK_SECRET` nel progetto Commerce. Configurare una destinazione Stripe in sandbox per gli eventi `customer.subscription.created`, `updated`, `deleted`, `paused` e `resumed`. La funzione verifica la firma e rilegge l’abbonamento da Stripe prima di aggiornare `commerce_test_subscriptions`. Il gestionale mostra lo stato di prova nella sezione Abbonamento.

## Ciclo di vita negozi

Un solo negozio non archiviato per titolare ordinario, indipendentemente dal piano; solo il Super Admin nominativo verificato è esente. Il trigger serializza la creazione per titolare e l'indice univoco protegge le richieste concorrenti. La cancellazione diretta della riga non è consentita.

La funzione di eliminazione richiede il nome esatto e controlla proprietario o Super Admin. Ritira il catalogo e archivia il negozio, senza cancellare l'account, ordini, immagini o riferimenti di fatturazione; l'indirizzo precedente rimane riservato e il titolare può creare un nuovo negozio. Gli ordini aperti e gli abbonamenti non terminati bloccano l'operazione: non viene simulata la cancellazione sul servizio Stripe. Gli URL firmati già emessi scadono al termine della loro validità. Il titolare può esportare i dati storici degli ordini in JSON. Questa conservazione prudenziale non definisce tempi legali di conservazione né una procedura di cancellazione definitiva: vanno formalizzati prima dell'uso commerciale effettivo.

## Revisione gestionale — 5 dicembre 2026 (solo sviluppo)

La migrazione `20261205160000_commerce_management.sql` aggiunge campi catalogo, scorte facoltative per prodotti senza varianti, storico del costo al momento dell'ordine, promozioni a prezzo finale con scadenza, codici sconto percentuali/fissi, configurazione pubblica aziendale, preferiti locali, disattivazione ordini pubblici, esportazione JSON, ricerca ordini paginata, registrazione manuale pagamenti/spedizioni e statistiche. I costi di acquisto e i dati aziendali riservati non fanno parte della proiezione pubblica. La duplicazione copia prodotti/varianti senza duplicare scorte, lascia il prodotto in bozza. Le immagini possono essere riordinate dopo upload e condividono i riferimenti privati: non si eliminano fisicamente dal bucket automaticamente.

Le statistiche sono operative su dati registrati dal negozio, non equivalgono a rendiconti fiscali: l'incassato è il totale degli ordini marcati pagati e non annullati; margine storico incompleto se mancano costi; visite sono sessioni browser deduplicate, indicative, non persone uniche verificate. Le promozioni di prodotto valgono sul prezzo base; una variante con prezzo specifico mantiene tale prezzo. I codici sconto sono calcolati sul server e il checkout mostra il totale prima dello sconto. I pagamenti/rimborsi sono annotazioni manuali: nessun incasso o rimborso reale è eseguito.

### Collaudo
- `npm run build` e `npm test`: 6 test superati, con PostgreSQL locale PGlite, inclusi isolamento tenant, limite negozi, archivio, promozioni, buoni, idempotenza, stock, blocco ordini disattivati, esportazione e dati storici.
- Chromium headless con API simulate: viewport 360×800, 768×1024, 1280×850; navigazione, creazione/modifica form, margine, statistiche, preferiti, dettaglio prodotto e controlli overflow verificati. Non è un collaudo end-to-end con Auth/Storage reali.
- Produzione non modificata. Migrazione non applicata al database remoto; applicare solo a un ambiente separato dopo revisione.

### Da completare prima di un rilascio commerciale pieno
- Stripe reale, pagamenti/rimborsi effettivi, fatturazione e ricavi ricorrenti verificati con webhook e riconciliazione; sandbox precedente conservata.
- Push ai clienti e Super Admin, consenso e infrastruttura di consegna; attualmente avviso in-app periodico per ordini nuovi, non push.
- Stati personalizzati sono etichette di lavorazione per ordine, non una macchina a stati configurabile; transizioni essenziali rimangono protette.
- Gestione amministrativa dell'account utente (sospensione globale e recupero account), configurazione avanzata spedizioni e tariffazione, promozioni avanzate e limite utilizzi dei codici, preferiti sincronizzati tra dispositivi, aggregazioni mensili/annuali dedicate, conservazione/limiti antiabuso delle metriche e policy legale di cancellazione definitiva.
- Collaudo con account reali, verifica upload e invio email in staging separato, dispositivi fisici e test concorrenti sotto carico.
