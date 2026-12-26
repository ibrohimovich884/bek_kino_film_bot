function detectVideoQuality(message, file) {
  const width = Number(message.video?.width || file.width || 0);
  const height = Number(message.video?.height || file.height || 0);
  if (!width || !height) return null;

  // Keng ekranli videolarda balandlik kichik bo'ladi (1920×800), shuning uchun uzun tomon ham hisobga olinadi.
  const long = Math.max(width, height);
  const short = Math.min(width, height);
  const quality = long >= 1800 || short > 800 ? 1080
    : long >= 1200 || short >= 600 ? 720
    : long >= 750 || short >= 420 ? 480
    : 360;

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
