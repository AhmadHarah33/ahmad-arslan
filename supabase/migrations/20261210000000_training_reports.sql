-- =============================================================================
-- Eğitim formu: a fourth report template kind, "training".
--
-- Like agreement templates, a training template lists the machine models it is
-- for (empty = the general one). Its checklist may contain section titles:
-- lines starting with "## " (e.g. "## Bakım") group the items under them.
-- A "people" field keeps who was trained as "name<TAB>title" rows.
--
-- Two starting templates: a general one and one for the FastForm metal
-- printers (from the manufacturer's 2-day training schedule, made compact).
-- The head can change both on the Report templates page.
--
-- Purely additive: widens one check and inserts two rows.
-- =============================================================================

alter table public.report_templates drop constraint if exists report_templates_kind_check;
alter table public.report_templates add constraint report_templates_kind_check
  check (kind in ('installation', 'repair', 'agreement', 'training'));

insert into public.report_templates (kind, name, fields, checklist, model_ids, position, created_by)
select v.kind, v.name, v.fields, v.checklist, v.model_ids, v.position, null::uuid
from (values
  ('training', 'Eğitim Formu',
   '[{"id":"complaint","type":"builtin","label":"Müşteri şikayeti","hidden":true},
     {"id":"findings","type":"builtin","label":"Tespit","hidden":true},
     {"id":"f_trainees","type":"people","label":"Eğitim alan kişiler"},
     {"id":"work_done","type":"builtin","label":"Eğitim özeti"},
     {"id":"result","type":"builtin","label":"Sonuç","hidden":true},
     {"id":"recommendations","type":"builtin","label":"Notlar"}]'::jsonb,
   '["## Cihaz tanıtımı",
     "Cihaz ve parçaları tanıtıldı",
     "Açma / kapama sırası gösterildi",
     "Güvenlik kuralları ve acil durum prosedürü anlatıldı",
     "## Kullanım",
     "Temel kullanım uygulamalı gösterildi",
     "Yazılım ve temel ayarlar anlatıldı",
     "## Bakım ve destek",
     "Günlük / periyodik bakım anlatıldı",
     "Sık görülen arızalar ve çözümleri anlatıldı",
     "Servis iletişim bilgileri verildi"]'::jsonb,
   '{}'::uuid[], 4),
  ('training', 'Eğitim Formu – FastForm',
   '[{"id":"complaint","type":"builtin","label":"Müşteri şikayeti","hidden":true},
     {"id":"findings","type":"builtin","label":"Tespit","hidden":true},
     {"id":"f_trainees","type":"people","label":"Eğitim alan kişiler"},
     {"id":"work_done","type":"builtin","label":"Eğitim özeti"},
     {"id":"result","type":"builtin","label":"Sonuç","hidden":true},
     {"id":"recommendations","type":"builtin","label":"Notlar"}]'::jsonb,
   '["## Cihaz tanıtımı ve kurulum",
     "Cihaz ve yardımcı ekipmanlar tanıtıldı (kompresör, chiller, tavlama fırını)",
     "Donanım parçaları ve bağlantılar gösterildi",
     "## Temel kullanım ve güvenlik",
     "Açma / kapama sırası (önce yardımcı cihazlar, kapatırken ters sıra)",
     "Endüstriyel PC arayüzü ve temel fonksiyonlar",
     "Bıçak terazileme ve toz besleme",
     "Güvenlik, koruyucu ekipman ve acil durum prosedürü",
     "Uygulamalı baskı yapıldı",
     "## Yazılım (Fastlayer)",
     "Kurulum ve temel kullanım (içe aktarma, döndürme, taşıma)",
     "Dosya formatı ve model hazırlama (onarım, doğru export)",
     "Model yerleşimi kuralları",
     "Destek ekleme ve destek parametreleri",
     "Dilimleme ve ana parametreler",
     "## Bakım",
     "Filtre bakımı (ters yıkama)",
     "Lazer ve optik bakımı (chiller sıcaklığı, su değişimi, lens temizliği)",
     "Toz besleme mekanizması bakımı",
     "Toz değişimi, temizliği ve eleme",
     "## Arıza giderme",
     "Sensörler (kapı, toz haznesi, oksijen) kontrol ve değişim",
     "Solid state röle, RTC4 kart, ters üfleme valfi",
     "Lens ve filtre değişimi",
     "Bıçak: düzensiz toz serme, hasar kontrolü, değişim ve kalibrasyon",
     "## Lazer kalibrasyonu",
     "Lazer gücü ölçümü",
     "X/Y ölçü kalibrasyonu ve hareket alanı (kırmızı ışık)"]'::jsonb,
   coalesce((
     select array_agg(m.id)
     from public.machine_models m
     join public.companies c on c.id = m.company_id
     where c.name ilike 'fastform'
       and m.name in ('M-140', 'M-220', 'FF-M140C', 'FF-M220', 'FF-M180D')
   ), '{}'::uuid[]), 5)
) as v(kind, name, fields, checklist, model_ids, position)
where not exists (select 1 from public.report_templates where kind = 'training');
