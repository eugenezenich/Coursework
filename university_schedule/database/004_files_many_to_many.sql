-- Миграция предыдущей структуры с метаданными в lesson_files.
-- Сохраняет ID файлов, их метаданные и связи с занятиями, не перемещая содержимое.
BEGIN;
SET LOCAL search_path TO public;

CREATE TABLE files (
    id serial PRIMARY KEY,
    "fileKey" varchar(80) NOT NULL UNIQUE,
    "fileName" varchar(255) NOT NULL,
    "fileType" varchar(50) NOT NULL,
    "sizeBytes" integer CHECK ("sizeBytes" > 0),
    "uploadedAt" timestamptz DEFAULT now()
);
INSERT INTO files(id,"fileKey","fileName","fileType","sizeBytes","uploadedAt")
SELECT id,"fileKey","fileName","fileType","sizeBytes","uploadedAt" FROM lesson_files;

SELECT setval(pg_get_serial_sequence('files','id'),
              COALESCE((SELECT max(id) FROM files), 1),
              EXISTS (SELECT 1 FROM files));
CREATE TEMP TABLE saved_lesson_file_links ON COMMIT DROP AS
SELECT "lessonId", id AS "fileId" FROM lesson_files;
DROP TABLE lesson_files;

CREATE TABLE lesson_files (
    "lessonId" integer NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
    "fileId" integer NOT NULL REFERENCES files(id) ON DELETE RESTRICT,
    PRIMARY KEY ("lessonId","fileId")
);
INSERT INTO lesson_files("lessonId","fileId")
SELECT "lessonId","fileId" FROM saved_lesson_file_links;
CREATE INDEX lesson_files_file_idx ON lesson_files("fileId");

COMMIT;
