# Common rules for every task (given to both workflows)

- Build a JSON HTTP API in TypeScript or JavaScript on Node 22.
- `npm start` must start the server; it listens on the port in the `PORT` environment variable.
- Data lives in memory. No database.
- Requests and responses are JSON. Errors return a JSON body like `{"error": "<message>"}`.
- Unknown ids return 404. Invalid input returns 400.
- Ids are strings chosen by the server.
