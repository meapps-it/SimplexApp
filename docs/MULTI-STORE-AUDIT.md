# Audit multi-negozio SimplexApp

Data verifica: 29 novembre 2026  
Branch: `feature/simplexapp-ecommerce`

## Esito sintetico

Il repository contiene già componenti riutilizzabili, ma non è ancora una piattaforma SaaS e-commerce multi-negozio pronta per nuovi commercianti. Non va confuso il sistema esistente di personalizzazione delle installazioni PWA con un sistema multi-tenant per negozi online.

## Cosa esiste già

### 1. SimplexApp centrale

- PWA statica in HTML, CSS e JavaScript.
- Catalogo pubblico di applicazioni e Area gestione.
- Edge Function `simplex-admin` con verifica della sessione Supabase e autorizzazione tramite `simplex_admins`.
- Gestione clienti/installazioni in `simplex_clients`, piani, moduli e personalizzazione grafica.
- Il backend mantiene segreti e credenziali lato server; il browser non riceve la service-role key.

### 2. Personalizzazione tenant già presente

I file `tenant-config.js`, `tenant-customization.js` e `backend/tenant-customization.sql` implementano un contratto di configurazione per installazioni/prodotti: nome, logo, colori, layout e moduli supportati.

Il documento `docs/TENANT_CUSTOMIZATION.md` chiarisce che una riga di `simplex_clients` rappresenta un'installazione di un prodotto. Non rappresenta un negozio autonomo. La configurazione viene sincronizzata con il manager remoto del prodotto.

**Conclusione:** il termine "tenant" nel codice attuale riguarda soprattutto branding e moduli di una PWA installata; non prova l'esistenza di un SaaS multi-store.

### 3. Shop V&G

- Il percorso `/shop/` su `simplexapp.it` reindirizza a `https://veglamour.cloud/`.
- La pagina V&G ha un proprio flusso di accesso clienti, sessioni e funzioni catalogo/ordini.
- Il codice shop usa il progetto Supabase centrale e funzioni dedicate V&G.
- Nel database centrale sono presenti tabelle V&G con dati e autorizzazioni specifici.

**Conclusione:** V&G ha un dominio pubblico separato, ma non è tecnicamente isolato in un progetto Supabase separato. Non va modificato né migrato come parte dell'audit iniziale.

## Lacune rispetto al SaaS multi-negozio

Non è stata individuata una struttura generale che implementi tutti questi elementi:

1. Entità negozio con ID stabile, proprietario, stato e piano.
2. Appartenenze multi-utente a un negozio e ruoli (proprietario, collaboratore, operatore).
3. Mappatura verificata tra hostname/dominio e negozio.
4. Dati e-commerce con tenant ID obbligatorio per prodotti, varianti, clienti, carrelli, ordini e impostazioni.
5. Policy RLS che autorizzino le operazioni in base all'appartenenza al negozio.
6. Separazione tra utenti amministratori del negozio e clienti finali che acquistano.
7. Onboarding per creazione negozio, dominio e piano.
8. Test automatici di isolamento tra due negozi.

Le tabelle gestionali esistenti che sono state controllate usano principalmente `user_id` e non un tenant/negozio condiviso. Questo non va sostituito alla cieca: alcuni gestionali esistenti possono dipendere proprio dal modello attuale.

## Rischio database e sicurezza

Il progetto Supabase centrale contiene oggetti di SimplexApp, V&G e altri prodotti. Gli advisor Supabase hanno segnalato tabelle con RLS attiva ma senza policy, incluse tabelle centrali SimplexApp e tabelle V&G. Un rilievo "RLS enabled, no policy" non dimostra da solo una vulnerabilità: può significare che l'accesso diretto è intenzionalmente negato e che il backend usa service role. Ogni tabella e ogni funzione devono essere verificate nel proprio flusso reale.

Non apportare correzioni generalizzate alle policy esistenti: potrebbero rompere applicazioni già operative o aprire dati privati.

## Direzione architetturale raccomandata

- Mantenere SimplexApp come prodotto centrale: marketing, autenticazione, onboarding, piani, fatturazione e gestione piattaforma.
- Introdurre un modello esplicito di negozi (tenant), domini verificati, membership e ruoli.
- Separare i dati dei negozi in un nuovo schema/progetto/ambiente di sviluppo dedicato, dopo aver confrontato costi, deploy e requisiti di hosting. Non riutilizzare subito le tabelle V&G o quelle dei gestionali esistenti.
- Realizzare prima un negozio demo e un secondo negozio demo con dati fittizi.
- Verificare che gli utenti di ciascun negozio non possano leggere, modificare o inferire dati dell'altro.
- Solo dopo, valutare un'integrazione pilota con V&G attraverso un piano di migrazione indipendente, backup e test di riconciliazione.

## Sequenza di lavoro

### Passo A - Completare la mappa tecnica
- Tracciare tutte le chiamate frontend verso Supabase e le Edge Functions.
- Identificare tutte le tabelle lette/scritte da ciascun prodotto.
- Ricostruire autenticazione, ruoli e autorizzazioni del negozio V&G.
- Verificare configurazione hosting e risoluzione dei domini.

### Passo B - Specificare il nuovo dominio dati
- Definire schema negozi, domini, membership e ruoli.
- Definire schema catalogo, varianti, immagini, clienti, carrelli e ordini.
- Specificare RLS, funzioni server e test negativi di accesso incrociato.
- Definire backup, export e cancellazione account/negozio.

### Passo C - Prototipo isolato
- Creare un ambiente Supabase di sviluppo separato.
- Usare esclusivamente dati fittizi.
- Testare due negozi e due proprietari, inclusi tentativi di accesso non autorizzato.
- Non collegare il traffico di produzione.

### Passo D - Pilota e rilascio
- Pianificare l'eventuale collegamento V&G in un progetto separato.
- Migrare solo dopo backup verificato e collaudo.
- Attivare il flusso di onboarding commerciale soltanto quando il criterio di isolamento è superato.

## Criterio di accettazione

Il prototipo è accettabile soltanto se due negozi condividono il motore applicativo senza condividere dati o permessi, con test automatizzati che dimostrino il rifiuto di accessi incrociati per utenti anonimi, utenti autenticati e ruoli diversi.

## Modifiche effettuate durante questo audit

Solo documentazione sul branch `feature/simplexapp-ecommerce`. Nessuna modifica a frontend, Edge Functions, schema Supabase, policy RLS, domini, hosting o dati V&G.
