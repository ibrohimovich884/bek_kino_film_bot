const crypto = require('node:crypto');

function randomNumericCode(length = 6) {
  const min = 10 ** (length - 1);
  const max = (10 ** length) - 1;
  return String(crypto.randomInt(min, max + 1));
}
async function uniqueContentId(db) {
  for (let i = 0; i < 30; i += 1) {
    const id = Number(randomNumericCode(6));
    const found = await db.query('SELECT 1 FROM contents WHERE id=$1', [id]);
    if (!found.rowCount) return id;
  }
  throw new Error('Unique content ID yaratib bo‘lmadi');
}
async function uniqueUploadCode(db) {
  for (let i = 0; i < 30; i += 1) {
    const code = randomNumericCode(10);
    const found = await db.query('SELECT 1 FROM media_variants WHERE upload_code=$1', [code]);
    if (!found.rowCount) return code;
  }
  throw new Error('Upload code yaratib bo‘lmadi');
}
function slugify(value) {
  return value.toLowerCase().trim().replace(/['ʻ’`]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || crypto.randomUUID();
}
module.exports = { randomNumericCode, uniqueContentId, uniqueUploadCode, slugify };
