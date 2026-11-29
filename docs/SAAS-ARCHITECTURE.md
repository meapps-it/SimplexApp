# SimplexApp SaaS e-commerce: architettura e piano di lavoro

## Obiettivo

Trasformare SimplexApp in una piattaforma SaaS multi-negozio. Ogni commerciante deve poter creare e gestire un negozio online autonomo, con catalogo, clienti, ordini, impostazioni e dominio propri. SimplexApp resta il marchio e il software centrale; i negozi sono esperienze pubbliche separate.

V&G (veglamour.cloud) è un possibile primo negozio pilota, ma deve restare operativo e i suoi dati non devono essere modificati durante la prima fase.

## Stato verificato al 29 novembre 2026

### Repository

- Repository: `meapps-it/SimplexApp`.
- Branch di lavoro: `feature/simplexapp-ecommerce`.
- Branch di sicurezza: `backup/pre-ecommerce-20261129`.
- Il branch di lavoro era identico a `main` al momento dell'audit.
- Il sito è una PWA statica in HTML, CSS e JavaScript, senza framework di produzione.
- Il sito attuale è una vetrina/catalogo di app con Area gestione.
- Esistono già funzioni per clienti, piani, moduli, branding delle installazioni e amministrazione server-side.

### Supabase centrale

- Progetto: `SimplexApp - Centrale` (`qfjwtawsqfwmsmrrgqfi`), stato attivo.
- Il progetto contiene già tabelle e funzioni appartenenti a SimplexApp, a gestionali collegati e al catalogo V&G.
- `simplex_clients` contiene già dati di cliente, prodotto, piano e branding. Non è però una tabella di negozi: non espone un identificativo tenant né una mappatura dei domini.
- Le tabelle gestionali principali `prodotti`, `categorie`, `clienti`, `ordini` e `righe_ordine` usano `user_id` per l'isolamento RLS.
- Le tabelle del catalogo V&G usano, in larga parte, `owner_id` e sono presenti nello stesso progetto Supabase.
- Non è stata individuata una struttura generale di negozi con slug/dominio e risoluzione tenant.

## Decisioni e vincoli

1. Non creare un nuovo progetto da zero: riutilizzare il repository e i componenti validi.
2. Non modificare `main`, il sito pubblicato o il branch di backup durante lo sviluppo.
3. Non applicare migrazioni, modifiche RLS, modifiche a Edge Functions o aggiornamenti di dati sul Supabase centrale in questa fase.
4. Non modificare, migrare o reimpostare i dati V&G senza un piano di migrazione separato, backup verificato e autorizzazione esplicita.
5. Il dominio personalizzato deve risolvere il negozio corretto, ma il dominio da solo non costituisce isolamento dei dati.
6. L'isolamento deve essere garantito dal backend e da RLS, non soltanto dall'interfaccia.
7. Prevedere fin dall'inizio più utenti autorizzati per negozio, ruoli e permessi; non assumere che un negozio equivalga sempre a un singolo account.
8. Ogni negozio deve avere configurazioni, catalogo, clienti e ordini separati. Il commerciante deve poter esportare i propri dati.

## Architettura obiettivo da progettare

- **SimplexApp centrale:** sito marketing, registrazione, login, onboarding, abbonamenti, assistenza e pannello piattaforma.
- **Negozio (tenant):** identità stabile, proprietario, stato, piano, slug e configurazione.
- **Domini:** associazione tra uno o più hostname verificati e un negozio.
- **Utenti del negozio:** appartenenza e ruolo espliciti, separati dall'identità del cliente finale che acquista.
- **Dati del negozio:** prodotti, categorie, varianti, immagini, clienti, carrelli, ordini e impostazioni con chiave tenant obbligatoria.
- **Sicurezza:** policy RLS con controllo dell'appartenenza al tenant; funzioni server-side per operazioni privilegiate; nessuna chiave service-role nel browser.
- **V&G:** candidato tenant pilota solo dopo aver verificato come collegare i dati esistenti senza alterare il servizio attuale.

I nomi delle tabelle, le policy e il flusso di risoluzione dei domini restano da progettare. Questo documento non autorizza né applica modifiche al database.

## Fasi

### Fase 1 - Audit e mappa delle dipendenze
- Individuare frontend, backend, funzioni Supabase, schema, policy RLS e flussi di autenticazione.
- Mappare quali componenti possono essere riutilizzati e quali sono specifici del catalogo app o di V&G.
- Verificare backup, branch e processi di deploy.

### Fase 2 - Progettazione multi-tenant
- Definire negozi, domini, appartenenze utenti, ruoli e piani.
- Disegnare le relazioni e le policy RLS.
- Definire come risolvere il negozio da hostname e come gestire domini non ancora verificati.
- Preparare test automatici per impedire accessi incrociati tra negozi.

### Fase 3 - Prototipo isolato
- Implementare schema e funzioni soltanto in ambiente di sviluppo separato.
- Creare due negozi fittizi e verificare lettura, scrittura, accessi anonimi e autenticati.
- Dimostrare che un utente di un negozio non può leggere o modificare dati dell'altro.
- Verificare backup e ripristino.

### Fase 4 - Primo negozio pilota
- Definire un piano specifico per V&G.
- Effettuare una migrazione controllata soltanto dopo backup e verifica di corrispondenza dei dati.
- Mantenere il dominio `veglamour.cloud` e il servizio esistente durante la transizione.
- Eseguire verifiche funzionali e di isolamento prima di cambiare il traffico pubblico.

### Fase 5 - Onboarding commerciale
- Trasformare la homepage SimplexApp in una presentazione chiara della piattaforma.
- Attivare creazione negozio, configurazione guidata, dominio e piano.
- Aprire le iscrizioni soltanto quando il flusso completo è verificato.

## Criterio di completamento minimo

La piattaforma non è pronta per clienti reali finché due negozi di prova non possono usare lo stesso backend senza alcuna possibilità di leggere, modificare o dedurre i dati privati dell'altro, e finché il ripristino dei dati non è stato provato.
