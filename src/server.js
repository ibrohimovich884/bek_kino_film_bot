const express = require('express');

const app = express();

app.get('/', (_req, res) => {
  res.status(200).send('BEK KINO FILM bot is running.');
});

app.get('/health', (_req, res) => {
  res.status(200).json({
    status: 'ok',
    service: 'bek-kino-film-bot'
  });
});

const port = Number(process.env.PORT) || 3000;

const server = app.listen(port, '0.0.0.0', () => {
  console.log(`HTTP server listening on 0.0.0.0:${port}`);
});

module.exports = server;
