import { createApp } from './src/app.js';

const port = Number(process.env.PORT) || 3000;
const server = createApp();

server.listen(port, () => {
  console.log(`Blog API listening on port ${port}`);
});
