CREATE SCHEMA IF NOT EXISTS atlas;

CREATE TABLE IF NOT EXISTS atlas.country (
  code char(3) PRIMARY KEY,
  name_zh text NOT NULL,
  name_en text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS atlas.species (
  id text PRIMARY KEY,
  name_zh text NOT NULL,
  name_en text NOT NULL,
  scientific_name text NOT NULL,
  category text NOT NULL,
  taxon text NOT NULL,
  country_code char(3) NOT NULL REFERENCES atlas.country(code),
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  habitat text NOT NULL,
  trend text NOT NULL,
  sort_order integer NOT NULL DEFAULT 0,
  data_status text NOT NULL DEFAULT 'curated',
  gbif_key bigint,
  gbif_status text,
  class_name text,
  category_source text NOT NULL DEFAULT 'curated',
  category_source_url text,
  category_updated_at date,
  occurrence_count integer NOT NULL DEFAULT 0,
  trend_source text NOT NULL DEFAULT 'curated',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Extend constraints kept from the first prototype.
ALTER TABLE atlas.species DROP CONSTRAINT IF EXISTS species_category_check;
ALTER TABLE atlas.species
  ADD CONSTRAINT species_category_check CHECK (category IN ('CR', 'EN', 'VU', 'NT', 'LC', 'DD', 'NE', 'EW', 'EX'));
ALTER TABLE atlas.species DROP CONSTRAINT IF EXISTS species_taxon_check;
ALTER TABLE atlas.species
  ADD CONSTRAINT species_taxon_check CHECK (taxon IN ('mammal', 'bird', 'reptile', 'amphibian', 'fish', 'other'));
ALTER TABLE atlas.species DROP CONSTRAINT IF EXISTS species_data_status_check;
ALTER TABLE atlas.species
  ADD CONSTRAINT species_data_status_check CHECK (data_status IN ('demo', 'curated', 'live', 'verified'));

ALTER TABLE atlas.species ADD COLUMN IF NOT EXISTS gbif_key bigint;
ALTER TABLE atlas.species ADD COLUMN IF NOT EXISTS gbif_status text;
ALTER TABLE atlas.species ADD COLUMN IF NOT EXISTS class_name text;
ALTER TABLE atlas.species ADD COLUMN IF NOT EXISTS category_source text NOT NULL DEFAULT 'curated';
ALTER TABLE atlas.species ADD COLUMN IF NOT EXISTS category_source_url text;
ALTER TABLE atlas.species ADD COLUMN IF NOT EXISTS category_updated_at date;
ALTER TABLE atlas.species ADD COLUMN IF NOT EXISTS occurrence_count integer NOT NULL DEFAULT 0;
ALTER TABLE atlas.species ADD COLUMN IF NOT EXISTS trend_source text NOT NULL DEFAULT 'curated';

CREATE INDEX IF NOT EXISTS species_category_idx ON atlas.species (category);
CREATE INDEX IF NOT EXISTS species_taxon_idx ON atlas.species (taxon);
CREATE INDEX IF NOT EXISTS species_country_idx ON atlas.species (country_code);
CREATE UNIQUE INDEX IF NOT EXISTS species_scientific_name_idx ON atlas.species (scientific_name);

CREATE TABLE IF NOT EXISTS atlas.threat (
  id bigserial PRIMARY KEY,
  species_id text NOT NULL REFERENCES atlas.species(id) ON DELETE CASCADE,
  label text NOT NULL,
  position integer NOT NULL DEFAULT 0,
  code text,
  severity text,
  scope text,
  source text NOT NULL DEFAULT 'curated',
  source_url text,
  UNIQUE (species_id, label)
);

ALTER TABLE atlas.threat ADD COLUMN IF NOT EXISTS code text;
ALTER TABLE atlas.threat ADD COLUMN IF NOT EXISTS severity text;
ALTER TABLE atlas.threat ADD COLUMN IF NOT EXISTS scope text;
ALTER TABLE atlas.threat ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'curated';
ALTER TABLE atlas.threat ADD COLUMN IF NOT EXISTS source_url text;

CREATE INDEX IF NOT EXISTS threat_species_idx ON atlas.threat (species_id, position);

CREATE TABLE IF NOT EXISTS atlas.asset (
  species_id text PRIMARY KEY REFERENCES atlas.species(id) ON DELETE CASCADE,
  image_path text NOT NULL,
  credit text NOT NULL,
  license text NOT NULL,
  source_url text NOT NULL,
  source text NOT NULL DEFAULT 'curated',
  fetched_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE atlas.asset ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'curated';
ALTER TABLE atlas.asset ADD COLUMN IF NOT EXISTS fetched_at timestamptz NOT NULL DEFAULT now();

-- Versioned releases: one row per published snapshot of the catalog.
CREATE TABLE IF NOT EXISTS atlas.release (
  id text PRIMARY KEY,
  label text NOT NULL,
  source text NOT NULL,
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('draft', 'published', 'withdrawn')),
  species_count integer NOT NULL DEFAULT 0,
  request_count integer NOT NULL DEFAULT 0,
  started_at timestamptz,
  published_at timestamptz NOT NULL DEFAULT now(),
  withdrawn_at timestamptz,
  notes text
);

CREATE INDEX IF NOT EXISTS release_status_idx ON atlas.release (status, published_at DESC);

CREATE TABLE IF NOT EXISTS atlas.release_member (
  release_id text NOT NULL REFERENCES atlas.release(id) ON DELETE CASCADE,
  species_id text NOT NULL REFERENCES atlas.species(id) ON DELETE CASCADE,
  name_zh text NOT NULL,
  name_en text NOT NULL,
  scientific_name text NOT NULL,
  taxon text NOT NULL,
  category text NOT NULL,
  category_source text NOT NULL,
  category_source_url text,
  category_updated_at date,
  occurrence_count integer NOT NULL DEFAULT 0,
  country_count integer NOT NULL DEFAULT 0,
  trend text,
  data_status text NOT NULL DEFAULT 'live',
  gbif_key bigint,
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  image_url text,
  image_credit text,
  image_license text,
  image_source_url text,
  PRIMARY KEY (release_id, species_id)
);

CREATE INDEX IF NOT EXISTS release_member_category_idx ON atlas.release_member (release_id, category);
CREATE INDEX IF NOT EXISTS release_member_taxon_idx ON atlas.release_member (release_id, taxon);

CREATE TABLE IF NOT EXISTS atlas.release_country (
  release_id text NOT NULL,
  species_id text NOT NULL,
  country_code char(3) NOT NULL REFERENCES atlas.country(code),
  occurrences integer NOT NULL DEFAULT 0,
  PRIMARY KEY (release_id, species_id, country_code),
  FOREIGN KEY (release_id, species_id) REFERENCES atlas.release_member(release_id, species_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS release_country_region_idx ON atlas.release_country (release_id, country_code);

-- Catalog entries that the sync walks. Curated species are seeded once; the
-- discovery script appends real GBIF species with live threat-status records.
CREATE TABLE IF NOT EXISTS atlas.tracked_species (
  id text PRIMARY KEY,
  gbif_key bigint UNIQUE,
  scientific_name text NOT NULL,
  name_en text,
  name_zh text,
  category_hint text NOT NULL,
  taxon text NOT NULL DEFAULT 'other',
  origin text NOT NULL DEFAULT 'discovered' CHECK (origin IN ('curated', 'discovered')),
  active boolean NOT NULL DEFAULT true,
  added_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS tracked_species_origin_idx ON atlas.tracked_species (origin, active);

-- Sampled georeferenced occurrences used for the global dot field.
CREATE TABLE IF NOT EXISTS atlas.release_point (
  release_id text NOT NULL,
  species_id text NOT NULL,
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  PRIMARY KEY (release_id, species_id, lat, lng),
  FOREIGN KEY (release_id, species_id) REFERENCES atlas.release_member(release_id, species_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS release_point_release_idx ON atlas.release_point (release_id);

CREATE TABLE IF NOT EXISTS atlas.evidence (
  id text PRIMARY KEY,
  source text NOT NULL,
  url text,
  locator text,
  excerpt text,
  license text,
  fetched_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS atlas.change_item (
  id bigserial PRIMARY KEY,
  from_release text NOT NULL REFERENCES atlas.release(id) ON DELETE CASCADE,
  to_release text NOT NULL REFERENCES atlas.release(id) ON DELETE CASCADE,
  species_id text NOT NULL REFERENCES atlas.species(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('category_change', 'added', 'removed')),
  reason text NOT NULL,
  old_category text,
  new_category text,
  old_occurrence integer,
  new_occurrence integer,
  evidence_id text REFERENCES atlas.evidence(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (from_release, to_release, species_id, kind)
);

CREATE INDEX IF NOT EXISTS change_item_pair_idx ON atlas.change_item (from_release, to_release, kind);

CREATE TABLE IF NOT EXISTS atlas.sync_run (
  id bigserial PRIMARY KEY,
  source text NOT NULL,
  status text NOT NULL CHECK (status IN ('running', 'success', 'partial', 'failed')),
  trigger text NOT NULL DEFAULT 'scheduled',
  release_id text REFERENCES atlas.release(id) ON DELETE SET NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  duration_ms integer,
  species_ok integer NOT NULL DEFAULT 0,
  species_failed integer NOT NULL DEFAULT 0,
  request_count integer NOT NULL DEFAULT 0,
  error text,
  stats jsonb NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS sync_run_started_idx ON atlas.sync_run (started_at DESC);

CREATE TABLE IF NOT EXISTS atlas.contribution (
  id bigserial PRIMARY KEY,
  species_id text REFERENCES atlas.species(id) ON DELETE SET NULL,
  field text NOT NULL,
  current_value text,
  proposed_value text NOT NULL,
  note text,
  source_url text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  reviewer text,
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE atlas.contribution ADD COLUMN IF NOT EXISTS source_url text;
ALTER TABLE atlas.contribution ADD COLUMN IF NOT EXISTS reviewer text;
ALTER TABLE atlas.contribution ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;

CREATE INDEX IF NOT EXISTS contribution_status_idx ON atlas.contribution (status, created_at DESC);

-- Cached IUCN Red List assessments. The API is authoritative but slow and
-- rate-limited; successful lookups are reused for 30 days so a sync only
-- queries species that are missing or stale.
CREATE TABLE IF NOT EXISTS atlas.iucn_cache (
  scientific_name text PRIMARY KEY,
  category text NOT NULL,
  assessment_id text,
  url text,
  assessed_on text,
  fetched_at timestamptz NOT NULL DEFAULT now()
);

-- Replaced by atlas.release / atlas.release_member.
DROP TABLE IF EXISTS atlas.dataset_release;

DROP VIEW IF EXISTS atlas.public_species;

CREATE OR REPLACE VIEW atlas.public_species AS
SELECT
  s.id,
  s.name_zh,
  s.name_en,
  s.scientific_name,
  s.category,
  s.category_source,
  s.taxon,
  s.country_code,
  c.name_zh AS country_name,
  s.lat,
  s.lng,
  s.habitat,
  s.trend,
  s.occurrence_count,
  s.sort_order,
  s.data_status,
  a.image_path,
  a.credit,
  a.license,
  a.source_url
FROM atlas.species s
JOIN atlas.country c ON c.code = s.country_code
LEFT JOIN atlas.asset a ON a.species_id = s.id;
