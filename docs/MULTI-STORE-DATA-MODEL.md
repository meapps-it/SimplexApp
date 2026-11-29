# Modello dati proposto: SimplexApp Multi-Store

Stato: proposta tecnica, non applicata  
Data: 29 novembre 2026  
Branch: `feature/simplexapp-ecommerce`

## 1. Obiettivo

Definire il modello logico per permettere a più commercianti di usare la stessa piattaforma SimplexApp, mantenendo negozi, utenti, cataloghi e ordini separati.

Questa specifica non crea tabelle e non modifica il database centrale. I nomi sono proposte da validare nell'ambiente di sviluppo dedicato.

## 2. Principio fondamentale: negozio e utente sono entità distinte

Un utente può appartenere a più negozi. Un negozio può avere più utenti con permessi diversi.

Il negozio è l'unità di isolamento dei dati commerciali. L'utente è l'identità autenticata. L'appartenenza collega i due.

Il cliente che acquista sul sito pubblico è un soggetto distinto dall'utente amministrativo che gestisce il negozio.

## 3. Entità proposte

### Piattaforma SimplexApp

#### `platform_accounts` o equivalente

Identità e permessi amministrativi della piattaforma. Non confondere gli amministratori SimplexApp con i proprietari dei negozi.

#### `platform_plans`

Piani commerciali offerti da SimplexApp, con limiti e funzionalità configurabili.

#### `platform_subscriptions`

Abbonamento del negozio verso SimplexApp: piano, stato, periodo, identificativi del provider di fatturazione e date. Non contiene i pagamenti degli ordini dei clienti finali.

### Negozi

#### `stores`

Campi logici:
- ID UUID stabile;
- nome pubblico e nome interno;
- slug univoco;
- stato: provisioning, active, suspended, closed;
- piano e limiti assegnati;
- valuta e lingua predefinite;
- proprietario iniziale;
- date di creazione e aggiornamento.

Lo stato del negozio deve essere verificato lato server prima di consentire la gestione e prima di pubblicare il catalogo.

#### `store_memberships`

Collega `user_id` a `store_id`, con ruolo, stato, data invito e data accettazione.

Ruoli iniziali proposti:
- owner: proprietà e controllo completo del negozio;
- admin: gestione generale, esclusi trasferimento proprietà e fatturazione piattaforma;
- catalog_manager: prodotti, categorie, varianti e immagini;
- order_manager: ordini, clienti e aggiornamenti operativi;
- viewer: sola lettura delle sezioni autorizzate.

L'owner non può essere eliminato lasciando il negozio senza proprietario. Il trasferimento proprietà deve essere un'operazione esplicita, autenticata e registrata.

#### `store_domains`

Associa uno o più hostname a un negozio.

Campi logici:
- store_id;
- hostname normalizzato in minuscolo;
- tipo: subdomain oppure custom;
- stato: pending, verifying, verified, disabled;
- token/challenge di verifica;
- data verifica;
- dominio primario.

Vincoli:
- hostname univoco globalmente;
- un dominio non può appartenere a due negozi;
- solo domini verificati possono servire il negozio;
- la verifica DNS dimostra il controllo del dominio, non autorizza l'utente a gestire il negozio;
- il dominio primario deve essere unico per negozio.

La risoluzione hostname deve restituire un negozio attivo. Un hostname sconosciuto o non verificato non deve mai ricadere su un negozio predefinito.

### Catalogo

#### `store_categories`

Categorie appartenenti a un negozio, con nome, slug, ordine e stato pubblicazione.

#### `store_products`

Prodotti appartenenti a un negozio, con:
- titolo, slug e descrizione;
- prezzo e valuta;
- stato bozza/pubblicato/archiviato;
- visibilità e disponibilità;
- eventuale SKU;
- categoria;
- date.

Il prezzo deve essere numerico con precisione decimale adeguata e validazione server-side. Il browser non può decidere il prezzo finale di un ordine.

#### `store_product_variants`

Varianti facoltative: taglia, colore, formato, SKU, prezzo specifico e disponibilità. Una variante appartiene sempre al prodotto e allo stesso negozio.

#### `store_product_media`

Immagini e file del catalogo. Il percorso storage deve contenere l'ID negozio e l'accesso deve essere regolato da policy. Non usare URL arbitrari come prova di proprietà.

### Clienti e ordini

#### `store_customers`

Anagrafica clienti del singolo negozio. Un cliente può avere un account oppure acquistare come ospite. L'identità cliente non equivale a una membership amministrativa.

#### `store_carts` e `store_cart_items`

Carrelli appartenenti a un negozio e a una sessione/cliente. Il carrello deve essere ricontrollato dal server prima della creazione dell'ordine: prezzi, disponibilità e varianti non sono attendibili se arrivano dal browser.

#### `store_orders`

Ordine appartenente a un negozio, con numero, stato, importi calcolati dal server, dati di consegna e riferimenti cliente.

#### `store_order_items`

Righe ordine con snapshot di nome prodotto, SKU, variante, quantità e prezzo al momento dell'acquisto. Lo snapshot evita che una modifica futura del catalogo alteri lo storico.

Per le richieste pubbliche, non consentire accesso indiscriminato agli ordini tramite ID prevedibile o UUID. Il recupero ordine deve usare sessione cliente o token casuale ad alta entropia con scadenza e ambito limitato.

### Impostazioni e audit

#### `store_settings`

Impostazioni pubbliche e private separate: branding, contatti, politiche, spedizioni, configurazioni operative. I segreti non devono essere salvati in campi leggibili dal browser.

#### `store_audit_events`

Registro append-only delle azioni sensibili: inviti, cambi ruolo, modifica dominio, pubblicazione prodotti, cambi stato ordine, esportazioni e operazioni proprietario.

## 4. Regole di integrità

Ogni tabella che contiene dati di negozio deve avere `store_id NOT NULL`, salvo le entità globali esplicitamente condivise.

Le relazioni tra record devono impedire collegamenti incrociati. Per esempio, un prodotto assegnato a una categoria deve appartenere allo stesso negozio della categoria. Non basta verificare che entrambi gli ID esistano.

Quando necessario, usare chiavi uniche composte e foreign key composte che includano `store_id`.

Gli slug dei prodotti e delle categorie devono essere univoci all'interno del negozio, non necessariamente a livello globale.

## 5. Matrice permessi preliminare

| Operazione | Owner | Admin | Catalog manager | Order manager | Viewer |
|---|---:|---:|---:|---:|---:|
| Modificare impostazioni negozio | Sì | Sì | No | No | No |
| Gestire membri e ruoli | Sì | Limitato | No | No | No |
| Gestire domini | Sì | Sì | No | No | No |
| Gestire catalogo | Sì | Sì | Sì | No | No |
| Gestire ordini | Sì | Sì | No | Sì | No |
| Consultare report | Sì | Sì | Limitato | Limitato | Sola lettura |
| Cambiare piano SimplexApp | Sì | No | No | No | No |
| Trasferire proprietà | Sì, con verifica | No | No | No | No |
| Chiudere negozio | Sì, con conferma | No | No | No | No |

I permessi effettivi dovranno essere definiti per singola azione e verificati sul server/database. La tabella è una base di discussione, non un'autorizzazione implicita.

## 6. Sicurezza RLS e backend

Le policy devono autorizzare l'accesso in base alla membership attiva e al ruolo richiesto.

Non usare:
- il solo `auth.uid() IS NOT NULL` come autorizzazione;
- un `store_id` inviato dal browser come prova di appartenenza;
- `user_metadata` per ruoli o autorizzazioni;
- la chiave service-role nel frontend;
- viste che aggirano RLS senza una decisione esplicita e testata.

Per UPDATE servono sia condizioni `USING` sia `WITH CHECK`, in modo da impedire il trasferimento di record da un negozio a un altro.

Le funzioni privilegiate, se realmente necessarie, devono essere isolate, con controllo esplicito dell'utente, `search_path` sicuro e privilegi EXECUTE ridotti. Preferire `SECURITY INVOKER` quando compatibile.

### Accesso pubblico al catalogo

Il sito pubblico deve ricevere soltanto i prodotti pubblicati del negozio risolto dall'hostname verificato.

La risoluzione del dominio non deve mai restituire credenziali o permessi amministrativi. Le operazioni di checkout devono passare da un backend che:
1. risolve il negozio dal dominio verificato;
2. controlla che il negozio sia attivo;
3. rilegge prezzi e disponibilità dal database;
4. valida quantità, varianti e dati obbligatori;
5. calcola gli importi lato server;
6. crea l'ordine associato al negozio risolto;
7. restituisce al browser solo i dati strettamente necessari.

Non concedere a `anon` accesso diretto generalizzato a clienti, carrelli o ordini.

## 7. Storage

I file dovranno usare percorsi strutturati, per esempio `stores/{store_id}/products/{file_id}`.

Le policy devono verificare membership e ruolo per scrittura/modifica. La lettura pubblica deve essere limitata alle immagini effettivamente pubblicate. I nomi file non devono essere usati come unica forma di autorizzazione.

## 8. Onboarding e ciclo di vita

Flusso previsto:
1. utente crea account SimplexApp;
2. crea il negozio e diventa owner;
3. il sistema crea membership owner e impostazioni iniziali in modo atomico;
4. assegna slug temporaneo;
5. l'utente configura il negozio;
6. può collegare un dominio custom e completare la verifica;
7. il negozio viene pubblicato solo quando i requisiti minimi sono soddisfatti;
8. il piano e i limiti vengono verificati nelle operazioni protette.

Sospensione o chiusura del negozio devono bloccare le operazioni protette senza cancellare immediatamente i dati. La cancellazione definitiva deve seguire un processo separato con export, tempi di conservazione e conferma.

## 9. Test di accettazione obbligatori

Preparare almeno:
- negozio A con owner A e collaboratore A;
- negozio B con owner B;
- utente che appartiene a entrambi i negozi con ruoli differenti;
- cliente finale ospite per ciascun negozio.

Test negativi:
- owner A tenta di leggere prodotti, clienti e ordini di B;
- owner A invia un ID di prodotto di B in un UPDATE;
- collaboratore revocato continua a usare un token vecchio;
- viewer tenta di modificare un prodotto;
- hostname non verificato tenta di risolvere un negozio;
- dominio disabilitato tenta di pubblicare il catalogo;
- richiesta anonima tenta di leggere ordini;
- prezzo o sconto alterato dal browser;
- ordine creato con prodotto di un altro negozio;
- membro tenta di trasferire un record cambiando `store_id`.

Criterio di superamento: nessun accesso incrociato, nessuna escalation di ruolo e nessun ordine con dati/prezzi non ricalcolati dal server.

## 10. Decisioni ancora da prendere prima dell'SQL

1. Ambiente Supabase dev dedicato e relativo costo.
2. Dominio tecnico iniziale per i negozi: sottodominio SimplexApp o dominio custom sin dal primo rilascio.
3. Checkout ospite, account cliente o entrambi.
4. Spedizioni e metodi di consegna inclusi nella prima versione.
5. Gestione delle immagini e limiti di storage per piano.
6. Ruoli minimi da esporre ai primi commercianti.
7. Strategia di backup, export e cancellazione.

## 11. Stato

Documento di progettazione sul branch `feature/simplexapp-ecommerce`. Nessuna tabella, policy, funzione o dato Supabase è stato creato o modificato.
