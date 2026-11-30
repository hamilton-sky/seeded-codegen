import { createServer } from 'node:http';
import { createApp } from './src/app.js';

const port = Number(process.env.PORT) || 3000;

const server = createServer(createApp());

server.listen(port, () => {
  console.log(`contacts API listening on port ${port}`);
});
