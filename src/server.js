const express = require('express');
const { checkDatabase } = require('./db');
const { getReadiness } = require('./services/readiness');

const app = express();
let ready = false;

app.get('/', (_req, res) => {
  res.status(200).send('BEK KINO FILM bot is running.');
});

// Liveness: process is alive, even while dependencies are starting.
app.get('/health', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'bek-kino-film-bot',
    application: ready ? 'started' : 'starting'
  });
});

// Readiness: the bot must be started and Neon PostgreSQL must respond.
app.get('/ready', async (_req, res) => {
  const result = await getReadiness({
    appReady: ready,
    checkDatabase
  });
  res.status(result.ready ? 200 : 503).json(result);
});

const port = Number(process.env.PORT) || 3000;
const server = app.listen(port, '0.0.0.0', () => {
  console.log(`HTTP server listening on 0.0.0.0:${port}`);
});

server.setReady = value => {
  ready = Boolean(value);
};

module.exports = server;
