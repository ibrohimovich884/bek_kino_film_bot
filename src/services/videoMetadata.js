function detectVideoQuality(message, file) {
  const width = Number(message.video?.width || file.width || 0);
  const height = Number(message.video?.height || file.height || 0);
  if (!width || !height) return null;

  // Use the shorter dimension so portrait and landscape videos are treated consistently.
  const resolution = Math.min(width, height);
  const quality = resolution <= 299 ? 240
    : resolution <= 419 ? 360
    : resolution <= 599 ? 480
    : resolution <= 800 ? 720
    : 1080;

  return `${quality}p`;
}

function extractVideoMetadata(message, file) {
  return {
    width: Number(message.video?.width || file.width || 0) || null,
    height: Number(message.video?.height || file.height || 0) || null,
    duration: Number(message.video?.duration || file.duration || 0) || null,
    mimeType: file.mime_type || null,
    fileName: file.file_name || null,
    fps: null
  };
}

module.exports = { detectVideoQuality, extractVideoMetadata };
