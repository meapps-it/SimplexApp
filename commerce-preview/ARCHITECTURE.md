# SimplexApp Commerce — MVP
## Scope
Separate commerce application; existing SimplexApp production and VG remain untouched until release approval. Local demo is not production.
## Backend
Use a dedicated backend project for commerce, not the existing VG or SimplexApp production database. Authentication via verified email. Each store has an immutable owner ID linked to the authenticated user. Products belong to a store. Private drafts are owner-only; public reads expose only published stores and published products. Customer details and orders are never publicly readable. Enable row-level authorization for all exposed tables and storage objects. Never expose privileged keys.
## Data model
- stores: id, owner_id, slug (unique), name, description, published, timestamps.
- products: id, store_id, name, description, category, price_minor, currency, published, timestamps.
- variants: id, product_id, sku, attributes, price_minor, stock.
- orders: id, store_id, status, currency, totals, timestamps.
- order_items: order_id, product reference, immutable title and price snapshots, quantity.
- customer contact details: restricted to authorized store owners and trusted checkout service.
- subscriptions: store owner, provider customer/subscription IDs, status; changes only through verified server webhooks.
## Release gates
1. Create isolated staging backend; verify email authentication and recovery.
2. Implement tenant policies and test anonymous access and cross-tenant read/write denial with two independent accounts.
3. Build real merchant CRUD, image upload and public slug routes.
4. Implement server-side checkout with validated prices, quantity, ownership, abuse protection and atomic writes.
5. Verify mobile UI, accessibility, backup/restore and error handling.
6. Implement privacy information, terms, retention, merchant responsibilities and applicable commerce obligations before real customer data.
7. Add subscription billing only after choosing pricing, provider configuration and testing webhook signatures and idempotency.
8. Deploy to separate staging URL; verify all flows before moving production domain.
## Current limitations
Prototype uses browser-local storage and external HTTPS image URLs. No real accounts, shared data, checkout, subscriptions or public store routes. No browser tests or live deployment completed.
