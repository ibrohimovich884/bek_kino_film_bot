async function getReadiness({ appReady, checkDatabase }) {
  if (!appReady) {
    return {
      ready: false,
      status: 'not_ready',
      database: 'not_checked'
    };
  }

  try {
    await checkDatabase();
    return {
      ready: true,
      status: 'ready',
      database: 'ok'
    };
  } catch (_error) {
    return {
      ready: false,
      status: 'not_ready',
      database: 'unavailable'
    };
  }
}

module.exports = { getReadiness };
