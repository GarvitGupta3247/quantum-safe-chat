# Upgrading

## From v0.5.x
No longer supported. v0.6 replaced the authentication, key storage and message protocol, and
v0.6–v0.7.0 carried a one-time "Upgrade legacy account" path for v0.5 accounts. v0.7.1 removed it:

* the server refuses to start on a v0.5 `store.json` (it no longer converts it);
* the `/api/legacy/start` route and `QSC_LEGACY_MIGRATION` setting are gone;
* old key material that v0.5 builds left in the browser's `localStorage` is deleted on load.

To move on from a v0.5 server, move `DATA_DIR/store.json` aside, start with an empty `DATA_DIR`,
and create new accounts.

## Between v0.6 and later versions
No action is needed. Keep `DATA_DIR` (and `OPAQUE_SERVER_SETUP`, if you set it): losing the OPAQUE
server setup locks every account out.
