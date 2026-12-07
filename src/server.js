const express = require('express');

const app = express();
let ready = false;

app.get('/', (_req, res) => {
  res.status(200).send('BEK KINO FILM bot is running.');
});

app.get('/health', (_req, res) => {
  res.status(200).json({
    status: ready ? 'ok' : 'starting',
    service: 'bek-kino-film-bot'
  });
});

app.get('/ready', (_req, res) => {
  res.status(ready ? 200 : 503).json({
    status: ready ? 'ready' : 'not_ready'
  });
});

const port = Number(process.env.PORT) || 3000;
const server = app.listen(port, '0.0.0.0', () => {
  console.log(`HTTP server listening on 0.0.0.0:${port}`);
});

server.setReady = value => {
  ready = Boolean(value);
};

module.exports = server;
