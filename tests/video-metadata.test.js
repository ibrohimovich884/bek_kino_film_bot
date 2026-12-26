const test = require('node:test');
const assert = require('node:assert/strict');
const { detectVideoQuality, extractVideoMetadata } = require('../src/services/videoMetadata');

test('detectVideoQuality uses the shorter video dimension', () => {
  assert.equal(detectVideoQuality({ video: { width: 1920, height: 1080 } }, {}), '1080p');
  assert.equal(detectVideoQuality({}, { width: 720, height: 1280 }), '720p');
});

test('detectVideoQuality handles widescreen videos', () => {
  const quality = (width, height) => detectVideoQuality({ video: { width, height } }, {});
  assert.equal(quality(1920, 800), '1080p');
  assert.equal(quality(1280, 534), '720p');
  assert.equal(quality(854, 358), '480p');
  assert.equal(quality(640, 360), '360p');
});

test('detectVideoQuality returns null when dimensions are unavailable', () => {
  assert.equal(detectVideoQuality({}, {}), null);
});

test('extractVideoMetadata normalizes Telegram metadata', () => {
  assert.deepEqual(
    extractVideoMetadata({
      video: { width: 1920, height: 1080, duration: 90 }
    }, { mime_type: 'video/mp4', file_name: 'movie.mp4' }),
    {
      width: 1920,
      height: 1080,
      duration: 90,
      mimeType: 'video/mp4',
      fileName: 'movie.mp4',
      fps: null
    }
  );
});
