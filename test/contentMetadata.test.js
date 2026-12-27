const test = require('node:test');
const assert = require('node:assert/strict');
const { parseExtendedMetadata } = require('../src/services/contentMetadata');
test('parses extended content metadata',()=>{const m=parseExtendedMetadata(['Premyera sanasi: 2024-03-15','Rejissyorlar: Christopher Nolan','Aktyorlar: Cillian Murphy (Oppenheimer); Emily Blunt','Mukofotlar: Oscar | Academy | Best Picture | 2024 | won','Treylerlar: https://example.com/trailer | Uzbek | ha'].join('\n'));assert.equal(m.release_date,'2024-03-15');assert.equal(m.people.length,3);assert.equal(m.people[1].character_name,'Oppenheimer');assert.equal(m.awards[0].result,'won');assert.equal(m.trailers[0].is_official,true);});
test('rejects invalid metadata',()=>{assert.throws(()=>parseExtendedMetadata('Premyera sanasi: 2024-02-31'));assert.throws(()=>parseExtendedMetadata('Mukofotlar: Award | Org | Cat | 2024 | unknown'));assert.throws(()=>parseExtendedMetadata('Treylerlar: example.com/video'));});
