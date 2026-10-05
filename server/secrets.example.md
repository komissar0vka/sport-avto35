# server/secrets/ (not in repo)

The real directory `server/secrets/` is gitignored and was NOT exported. The code reads these files
(chmod 600), formats taken from the code that parses them:

- `admin_login.txt` - admin panel login/password
- `onec_odata.txt` - `username: ...` / `password: ...` (1C OData HTTP Basic, scripts/import_1c_odata.mjs)
- `glpi_office_vm.txt` - `host: ...` / `port: ...` / `user: ...` / `password: ...` (SSH jump-box, scripts/run_onec_tunnel.sh)
- `ravenol_account.txt` - `email: ...` / `password: ...` (server/src/ravenolVinDecoder.js)
- `onec_orders_api.txt` - 1C orders API credentials
- `suppliers.xml` - supplier credentials (marked as not used in PROJECT_MAP.md)

Fill them on the server only; never commit.
