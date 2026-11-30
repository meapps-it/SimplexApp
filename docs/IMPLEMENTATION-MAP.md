# Mappa tecnica e dipendenze SimplexApp SaaS

Data verifica: 29 novembre 2026  
Branch: `feature/simplexapp-ecommerce`

## Scopo

Questo documento completa l'audit iniziale con una mappa dei componenti effettivamente individuati nel repository e nel progetto Supabase centrale. È una fotografia tecnica, non un'autorizzazione a modificare il database o i servizi live.

## 1. Repository e runtime

- Repository: `meapps-it/SimplexApp`.
- Branch di lavoro: `feature/simplexapp-ecommerce`.
- Branch principale: `main`, non modificato.
- Il sito è una PWA statica HTML/CSS/JavaScript, senza framework applicativo di produzione.
- `index.html` contiene le viste pubbliche e l'area amministrativa.
- `app.js` gestisce catalogo, navigazione, pannello admin, clienti/licenze, moduli e pubblicazione.
- `cloud.js` centralizza le chiamate Supabase, il rinnovo della sessione e le chiamate alla Edge Function.
- `tenant-config.js` e `tenant-customization.js` gestiscono la personalizzazione delle installazioni PWA.
- `shop/` contiene il frontend dedicato al catalogo V&G e i relativi moduli.
- `backend/` contiene SQL e sorgenti TypeScript delle funzioni centrali.
- I test esistenti sono basati su Node test runner e JSDOM; non costituiscono ancora test di isolamento multi-tenant.

## 2. Flusso di accesso amministrativo SimplexApp

### Browser

1. `cloud.js` usa l'URL del progetto Supabase centrale e una chiave pubblicabile.
2. Il login usa Supabase Auth con password.
3. La sessione amministrativa viene conservata in localStorage e rinnovata tramite refresh token.
4. Le chiamate amministrative inviano il bearer token alla funzione `simplex-admin`.
5. Il browser non contiene la service-role key.

La chiave pubblicabile nel client non è un segreto. La sicurezza dipende da RLS, autorizzazioni server-side e corretta gestione delle funzioni.

### Edge Function `simplex-admin`

- Il progetto centrale espone una funzione attiva con slug `simplex-admin`.
- La configurazione della funzione indica `verify_jwt=false`: il codice effettua comunque la verifica manuale del bearer token tramite Auth prima delle azioni amministrative.
- Il codice recupera l'utente autenticato e verifica la presenza del suo ID in `simplex_admins`.
- Le operazioni sul database usano la service-role key esclusivamente lato server.
- Le azioni amministrative comprendono gestione catalogo app, clienti/licenze, moduli, branding, upload, configurazioni e sincronizzazione con i manager dei prodotti.
- L'azione `client-config` usa una licenza casuale come credenziale per restituire la configurazione limitata di un'installazione; non è il flusso di login del futuro negozio e-commerce.

### Conseguenza architetturale

L'attuale funzione è un backend amministrativo della piattaforma e del catalogo app. Non deve diventare automaticamente il backend operativo di tutti i negozi: le autorizzazioni e le azioni vanno separate per responsabilità, con test specifici.

## 3. Personalizzazione installazioni: cosa fa e cosa non fa

Il contratto in `tenant-config.js` gestisce:
- nome e sottotitolo dell'app;
- nome attività;
- logo e icona;
- palette colori;
- posizione del menu;
- moduli e relative dipendenze.

La tabella `simplex_clients` rappresenta un cliente/installazione di un prodotto. Il salvataggio può sincronizzare la configurazione con il manager remoto di quella PWA.

Non rappresenta:
- un negozio e-commerce autonomo;
- il proprietario commerciale del negozio con membership;
- il dominio pubblico del negozio;
- clienti finali, carrelli o ordini del negozio.

Il nome storico "tenant" in questi file non deve guidare il nuovo schema e-commerce.

## 4. Fotografia del progetto Supabase centrale

Progetto: `SimplexApp - Centrale`  
Project ref: `qfjwtawsqfwmsmrrgqfi`  
Regione: `eu-central-1`  
PostgreSQL: major version 17  
Stato rilevato: attivo e sano.

Alla verifica risultano 55 tabelle nel schema `public`, tutte con RLS abilitata. Il database ospita oggetti di più prodotti, non soltanto SimplexApp.

Esempi di dati/tabelle presenti al momento della lettura:
- `prodotti`: 245 righe;
- `prodotti_foto`: 1.430 righe;
- `clienti`: 66 righe;
- `ordini`: 60 righe;
- `righe_ordine`: 56 righe;
- tabelle `vg_*` per catalogo, accessi, clienti, notifiche, messaggi, promozioni e sessioni;
- tabelle SimplexApp, Turni Operai Italia, SpesaScan e altri componenti.

I conteggi sono una fotografia al momento della verifica e possono cambiare.

### Tabelle gestionali

Le tabelle `prodotti`, `categorie`, `clienti`, `ordini` e `righe_ordine` usano il modello esistente basato su `user_id` e sulle policy del gestionale. Non vanno convertite in tabelle multi-tenant durante questo lavoro.

### Tabelle V&G

Le tabelle V&G sono nello stesso progetto Supabase centrale, anche se il sito pubblico usa un dominio separato. Sono presenti dati reali di catalogo, sessioni, clienti e attività. Il dominio separato non equivale a un backend separato.

Nessuna modifica o migrazione V&G è inclusa in questa fase.

### Tabelle SimplexApp

Sono presenti, tra le altre:
- `simplex_apps` e `simplex_site` per il catalogo pubblico;
- `simplex_admins` per l'autorizzazione amministrativa;
- `simplex_private_settings` per credenziali riservate;
- `simplex_clients` e `simplex_product_modules` per installazioni, clienti, moduli e personalizzazione.

Le tabelle riservate vengono gestite dalla Edge Function con service role. L'assenza di policy dirette può essere intenzionale.

## 5. RLS e advisory di sicurezza

La lettura di `pg_policies` ha rilevato 24 tabelle dello schema `public` con RLS attiva ma senza policy. Gli advisory Supabase riportano inoltre rilievi in altri schemi, per un totale superiore nel report.

Questo rilievo non dimostra da solo una vulnerabilità: con RLS attiva e nessuna policy, l'accesso diretto tramite i ruoli ordinari è normalmente negato. In diversi casi il progetto usa deliberatamente il backend con service role.

Gli advisory hanno segnalato anche:
- funzioni con `search_path` modificabile;
- funzioni `SECURITY DEFINER` eseguibili da ruoli anonimi o autenticati.

Questi elementi richiedono un audit funzione per funzione, verificando corpo, privilegi, chiamanti e uso previsto. Non applicare revoche o modifiche globali: alcune funzioni potrebbero essere necessarie a flussi già operativi.

Riferimenti ufficiali:
- [RLS e sicurezza Supabase](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Database linter Supabase](https://supabase.com/docs/guides/database/database-linter)

## 6. Ambienti Supabase disponibili

Nell'organizzazione sono stati individuati:
- `SimplexApp - Centrale`: attivo, progetto condiviso dai servizi attuali;
- `Simplex Gestionale`: attivo, da trattare come progetto applicativo esistente, non come ambiente dev;
- `tazfood-lavorazioni`: inattivo.

Non è stato individuato un progetto chiaramente dedicato allo sviluppo del nuovo SaaS multi-store.

Non creare né usare un ambiente finché non sono stati verificati costi, disponibilità, piano, backup e modalità di accesso. Non usare il database di produzione del Gestionale come laboratorio.

## 7. Decisioni tecniche per il nuovo SaaS

La nuova architettura dovrà introdurre un modello separato con almeno:

- `stores`: identità stabile del negozio, proprietario iniziale, stato, piano e slug;
- `store_memberships`: utenti associati al negozio e ruolo;
- `store_domains`: hostname, stato di verifica e negozio associato;
- `store_settings`: configurazioni pubbliche e private distinte;
- `store_products`, categorie e varianti;
- immagini e risorse con percorso/ownership del negozio;
- clienti finali, carrelli, ordini e righe ordine;
- log/audit delle azioni sensibili.

I nomi sono indicativi e non costituiscono ancora uno schema SQL approvato.

### Regole non negoziabili

1. Ogni dato privato del negozio deve avere un'associazione tenant obbligatoria e coerente.
2. Le membership e i ruoli devono essere verificati lato database/backend, non soltanto nella UI.
3. Il proprietario di un negozio non può cambiare il tenant di un record con una richiesta UPDATE.
4. Il dominio identifica il negozio pubblico, ma non concede privilegi amministrativi.
5. Il cliente finale che acquista non è un membro amministrativo del negozio.
6. Le operazioni di piattaforma (piani, fatturazione, sospensione) sono separate dalle operazioni del negozio.
7. Le chiavi service-role non devono mai essere esposte al browser.
8. Le viste devono rispettare RLS, usando ove appropriato `security_invoker` su PostgreSQL 15+.
9. Le funzioni privilegiate devono essere ridotte al minimo, con privilegi EXECUTE espliciti e `search_path` sicuro.
10. Backup, export e ripristino devono essere provati prima del pilota.

## 8. Prossime attività

### A. Completare la mappa
- Mappare tutti i flussi di accesso e le chiamate frontend.
- Associare ogni funzione Edge alle tabelle che legge e modifica.
- Verificare i flussi V&G solo in lettura e documentare le dipendenze, senza modificarli.
- Verificare hosting, domini e processo di deploy del sito statico.

### B. Definire il modello
- Scrivere schema concettuale e matrice ruoli/permessi.
- Preparare SQL versionato soltanto dopo aver scelto l'ambiente dev.
- Preparare test automatici per due negozi e più ruoli.
- Prevedere test negativi: accesso anonimo, IDOR, cambio tenant, dominio non verificato, collaboratore revocato.

### C. Prototipare senza produzione
- Usare un progetto/branch dev chiaramente separato e dati fittizi.
- Dimostrare isolamento tra due negozi.
- Eseguire backup e ripristino.
- Non collegare traffico pubblico né migrare V&G in questa fase.

## 9. Stato delle modifiche

Questo documento è documentazione aggiunta al branch `feature/simplexapp-ecommerce`.

Durante la verifica:
- non sono state eseguite scritture sul database;
- non sono state modificate policy RLS;
- non sono state distribuite Edge Functions;
- non sono stati modificati domini, hosting o traffico pubblico;
- non sono stati modificati `main` o il branch di backup.
