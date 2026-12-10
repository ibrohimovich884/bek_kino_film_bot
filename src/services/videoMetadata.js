function detectVideoQuality(message, file) {
  const width = Number(message.video?.width || file.width || 0);
  const height = Number(message.video?.height || file.height || 0);
  if (!width || !height) return null;
  return `${Math.min(width, height)}p`;
}

function extractVideoMetadata(message, file) {
  const width = Number(message.video?.width || file.width || 0) || null;
  const height = Number(message.video?.height || file.height || 0) || null;
  const duration = Number(message.video?.duration || file.duration || 0) || null;
  const fileSize = Number(file.file_size || message.video?.file_size || 0) || null;

  // Telegram odatda codec va aniq bitrate bermaydi. Bitrate fayl hajmi/davomiyligidan
  // hisoblangan umumiy (audio + video) o'rtacha qiymat bo'lib, taxminiy hisoblanadi.
  const averageBitrateKbps = fileSize && duration
    ? Math.round((fileSize * 8) / duration / 1000)
    : null;

  return {
    width,
    height,
    duration,
    mimeType: file.mime_type || null,
    fileName: file.file_name || null,
    fps: null,
    averageBitrateKbps,
    videoCodec: file.video_codec || message.video?.video_codec || null,
    audioCodec: file.audio_codec || message.video?.audio_codec || null
  };
}

module.exports = { detectVideoQuality, extractVideoMetadata };
