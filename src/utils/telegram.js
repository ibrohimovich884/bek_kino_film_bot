function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"]/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'
  }[c]));
}

function fitCaptionLines(lines, limit = 1024) {
  // '' — ataylab qo'yilgan bo'sh qator, u saqlanadi.
  const validLines = lines.filter(line => line !== null && line !== undefined && line !== false);
  const requiredLine = validLines.pop() || '';
  const budget = Math.max(0, limit - requiredLine.length - 2);
  const result = [];
  let omitted = false;

  for (const line of validLines) {
    if ([...result, line].join('\n').length > budget) {
      omitted = true;
      continue;
    }
    result.push(line);
  }

  if (omitted && [...result, '…', requiredLine].join('\n').length <= limit) {
    result.push('…');
  }
  result.push(requiredLine);
  return result.join('\n');
}

function formatDuration(seconds) {
  if (!seconds) return 'Aniqlanmadi';
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return h
    ? [h, m, s].map(x => String(x).padStart(2, '0')).join(':')
    : [m, s].map(x => String(x).padStart(2, '0')).join(':');
}

module.exports = { escapeHtml, fitCaptionLines, formatDuration };
