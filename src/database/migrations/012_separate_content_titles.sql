-- Separate the Uzbek display title from searchable international titles.
CREATE TABLE IF NOT EXISTS content_aliases (
  id BIGSERIAL PRIMARY KEY,
  content_id INTEGER NOT NULL REFERENCES contents(id) ON DELETE CASCADE,
  alias TEXT NOT NULL CHECK (length(btrim(alias)) BETWEEN 1 AND 250),
  language VARCHAR(12) NOT NULL DEFAULT 'other',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS content_aliases_content_alias_uq
  ON content_aliases (content_id, lower(btrim(alias)));
CREATE INDEX IF NOT EXISTS content_aliases_alias_search_idx
  ON content_aliases (lower(btrim(alias)));

WITH titles(code, title, original_title) AS (
  VALUES
  ('9304','Uzuklar hukmdori 3: Qirolning qaytishi','The Lord of the Rings: The Return of the King'),
  ('4092','Garri Potter va Azkaban mahbusi','Harry Potter and the Prisoner of Azkaban'),
  ('9427','Forsaj 3: Tokio Drift','The Fast and the Furious: Tokyo Drift'),
  ('9677','Garri Potter va Feniks ordeni','Harry Potter and the Order of the Phoenix'),
  ('6675','Garri Potter va Maxfiy hujra','Harry Potter and the Chamber of Secrets'),
  ('8263','Uyda yolg‘iz','Home Alone'),
  ('3742','Uyda yolg‘iz 2: Nyu-Yorkda yo‘qolgan','Home Alone 2: Lost in New York'),
  ('2380','Garri Potter va Olov qadah','Harry Potter and the Goblet of Fire'),
  ('2667','Forsaj','The Fast and the Furious'),
  ('8252','Uyda yolg‘iz 4','Home Alone 4: Taking Back the House'),
  ('5790','Uyda yolg‘iz 3','Home Alone 3'),
  ('3532','Uzuklar hukmdori 2: Ikki qal’a','The Lord of the Rings: The Two Towers'),
  ('9292','Uyda yolg‘iz 6','Home Sweet Home Alone'),
  ('7073','Kuzatuvchilar','The Watchers'),
  ('8614','Yo‘l-yo‘l pijamali bola','The Boy in the Striped Pajamas'),
  ('7714','57 soniya','57 Seconds'),
  ('5228','Uzuklar hukmdori 1: Uzuk birodarligi','The Lord of the Rings: The Fellowship of the Ring'),
  ('5643','Forsaj 2','2 Fast 2 Furious'),
  ('8120','Garri Potter va Yarim qonli shahzoda','Harry Potter and the Half-Blood Prince'),
  ('6456','Garri Potter va Falsafa toshi','Harry Potter and the Philosopher’s Stone'),
  ('9430','Bir yarim josus','Central Intelligence'),
  ('6850','Uyda yolg‘iz 5: Bayramdagi talonchilik','Home Alone: The Holiday Heist')
)
UPDATE contents c
SET title=t.title, original_title=t.original_title, updated_at=NOW()
FROM titles t
WHERE c.code=t.code;

INSERT INTO content_aliases (content_id, alias, language)
SELECT c.id, v.alias, v.language
FROM (VALUES
  ('9304','The Lord of the Rings 3','en'),('9304','Возвращение короля','ru'),('9304','Uzuklar hukmdori 3','uz'),
  ('4092','Harry Potter 3','en'),('4092','Гарри Поттер и узник Азкабана','ru'),('4092','Garri Potter 3','uz'),
  ('9427','Tokyo Drift','en'),('9427','Тройной форсаж: Токийский дрифт','ru'),('9427','Forsaj 3','uz'),
  ('9677','Harry Potter 5','en'),('9677','Гарри Поттер и Орден Феникса','ru'),('9677','Garri Potter 5','uz'),
  ('6675','Harry Potter 2','en'),('6675','Гарри Поттер и Тайная комната','ru'),('6675','Garri Potter 2','uz'),
  ('8263','Один дома','ru'),('8263','Home Alone 1','en'),('8263','Uyda yolg‘iz 1','uz'),
  ('3742','Один дома 2: Затерянный в Нью-Йорке','ru'),('3742','Home Alone 2','en'),('3742','Uyda yolg‘iz 2','uz'),
  ('2380','Harry Potter 4','en'),('2380','Гарри Поттер и Кубок огня','ru'),('2380','Garri Potter 4','uz'),
  ('2667','Fast and Furious 1','en'),('2667','Форсаж','ru'),('2667','Forsaj 1','uz'),
  ('8252','Один дома 4','ru'),('8252','Home Alone 4','en'),('8252','Uyda yolg‘iz 4','uz'),
  ('5790','Один дома 3','ru'),('5790','Home Alone 3','en'),('5790','Uyda yolg‘iz 3','uz'),
  ('3532','The Two Towers','en'),('3532','Две крепости','ru'),('3532','Uzuklar hukmdori 2','uz'),
  ('9292','Один дома 6','ru'),('9292','Home Alone 6','en'),('9292','Uyda yolg‘iz 6','uz'),
  ('7073','Наблюдатели','ru'),('7073','The Watchers (2024)','en'),
  ('8614','Мальчик в полосатой пижаме','ru'),('8614','The Boy in the Striped Pajamas','en'),
  ('7714','57 секунд','ru'),('7714','57 Seconds','en'),
  ('5228','The Fellowship of the Ring','en'),('5228','Братство кольца','ru'),('5228','Uzuklar hukmdori 1','uz'),
  ('5643','2 Fast 2 Furious','en'),('5643','Двойной форсаж','ru'),('5643','Forsaj 2','uz'),
  ('8120','Harry Potter 6','en'),('8120','Гарри Поттер и Принц-полукровка','ru'),('8120','Garri Potter 6','uz'),
  ('6456','Harry Potter 1','en'),('6456','Гарри Поттер и философский камень','ru'),('6456','Garri Potter 1','uz'),
  ('9430','Полтора шпиона','ru'),('9430','Central Intelligence','en'),('9430','Poltora shpiona','uz'),
  ('6850','Один дома 5: Праздничное ограбление','ru'),('6850','Home Alone 5','en'),('6850','Uyda yolg‘iz 5','uz')
) AS v(code,alias,language)
JOIN contents c ON c.code=v.code
ON CONFLICT (content_id, (lower(btrim(alias)))) DO NOTHING;

INSERT INTO content_aliases (content_id, alias, language)
SELECT id, original_title, 'en'
FROM contents
WHERE original_title IS NOT NULL AND btrim(original_title)<>''
ON CONFLICT (content_id, (lower(btrim(alias)))) DO NOTHING;

INSERT INTO schema_migrations (version)
VALUES ('012_separate_content_titles.sql')
ON CONFLICT (version) DO NOTHING;
