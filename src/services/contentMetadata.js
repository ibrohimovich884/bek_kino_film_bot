const ROLES = ['director','writer','actor','producer','composer','cinematographer'];
const LABELS = {'premyera sanasi':'release_date','rejissyorlar':'director','ssenariy mualliflari':'writer','aktyorlar':'actor','prodyuserlar':'producer','bastakorlar':'composer','operatorlar':'cinematographer','mukofotlar':'awards','treylerlar':'trailers'};
function parseExtendedMetadata(input) {
 const out={people:[],awards:[],trailers:[]};
 for (const line of String(input||'').split(/\r?\n/)) {
  const i=line.indexOf(':'); if(i<0) continue;
  const key=LABELS[line.slice(0,i).trim().toLocaleLowerCase()], value=line.slice(i+1).trim(); if(!key||!value) continue;
  if(key==='release_date') { if(!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error('Premyera sanasi YYYY-MM-DD formatida bo‘lsin.'); const date=new Date(value+'T00:00:00Z'); if(Number.isNaN(date.getTime())||date.toISOString().slice(0,10)!==value) throw new Error('Premyera sanasi haqiqiy sana emas.'); out.release_date=value; }
  else if(ROLES.includes(key)) for(const item of value.split(';').map(x=>x.trim()).filter(Boolean)) { const m=item.match(/^(.+?)(?:\s*\((.+)\))?$/); out.people.push({full_name:m[1].trim(),role:key,character_name:m[2]?.trim()||null}); }
  else if(key==='awards') for(const item of value.split(';').map(x=>x.trim()).filter(Boolean)) { const [award_name,award_organization,award_category,year,result]=item.split('|').map(x=>x.trim()); const award_year=year?Number(year):null; if(!award_name|| (award_year!==null&&(!Number.isInteger(award_year)||award_year<1880||award_year>2200)) || !['won','nominated','shortlisted'].includes(result||'won')) throw new Error('Mukofot formati: Nomi | Tashkilot | Yo‘nalish | Yil | won/nominated/shortlisted'); out.awards.push({award_name,award_organization:award_organization||null,award_category:award_category||null,award_year,result:result||'won'}); }
  else if(key==='trailers') for(const item of value.split(';').map(x=>x.trim()).filter(Boolean)) { const [url,language,official]=item.split('|').map(x=>x.trim()); if(!/^https?:\/\//i.test(url||'')) throw new Error('Treyler havolasi http(s) bilan boshlansin.'); out.trailers.push({url,language:language||null,is_official:['ha','yes','true','official'].includes((official||'').toLowerCase())}); }
 }
 return out;
}
async function persistExtendedMetadata(client,contentId,data) {
 if(data.release_date) await client.query('UPDATE contents SET release_date=$1,updated_at=NOW() WHERE id=$2',[data.release_date,contentId]);
 for(const p of data.people||[]) { const q=await client.query('SELECT id FROM people WHERE LOWER(BTRIM(full_name))=LOWER(BTRIM($1)) ORDER BY id LIMIT 1',[p.full_name]); const id=q.rows[0]?.id || (await client.query('INSERT INTO people(id,full_name) VALUES(nextval(\'people_id_seq\'),$1) RETURNING id',[p.full_name])).rows[0].id; await client.query('INSERT INTO content_people(content_id,person_id,role,character_name,credit_order) VALUES($1,$2,$3,$4,0) ON CONFLICT(content_id,person_id,role) DO UPDATE SET character_name=EXCLUDED.character_name',[contentId,id,p.role,p.character_name]); }
 for(const a of data.awards||[]) await client.query('INSERT INTO content_awards(id,content_id,award_name,award_organization,award_category,award_year,result) VALUES(nextval(\'content_awards_id_seq\'),$1,$2,$3,$4,$5,$6)',[contentId,a.award_name,a.award_organization,a.award_category,a.award_year,a.result]);
 for(const t of data.trailers||[]) await client.query('INSERT INTO content_trailers(id,content_id,url,language,is_official) VALUES(nextval(\'content_trailers_id_seq\'),$1,$2,$3,$4)',[contentId,t.url,t.language,t.is_official]);
}
module.exports={parseExtendedMetadata,persistExtendedMetadata};