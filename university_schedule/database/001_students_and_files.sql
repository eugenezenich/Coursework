-- Миграция предыдущей схемы (до появления students).
-- Выполнять один раз в существующей базе schedule при остановленном сервере.
BEGIN;
SET LOCAL search_path TO public;

CREATE TABLE students (
    id serial PRIMARY KEY,
    name varchar(100) NOT NULL
);
CREATE TABLE student_group_memberships (
    "studentId" integer NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    "groupId" integer NOT NULL REFERENCES student_groups(id) ON DELETE RESTRICT,
    PRIMARY KEY ("studentId", "groupId")
);
CREATE INDEX memberships_group_idx ON student_group_memberships("groupId");

ALTER TABLE users ADD COLUMN "studentId" integer UNIQUE REFERENCES students(id) ON DELETE RESTRICT;

-- Используем ID существующих аккаунтов для переноса однозначной связи.
INSERT INTO students(id, name)
SELECT id, name FROM users WHERE role = 'student';
INSERT INTO student_group_memberships("studentId","groupId")
SELECT id, "groupId" FROM users WHERE role = 'student';
SELECT setval(pg_get_serial_sequence('students', 'id'),
              COALESCE((SELECT max(id) FROM students), 1),
              EXISTS (SELECT 1 FROM students));
UPDATE users SET "studentId" = id WHERE role = 'student';

ALTER TABLE users DROP CONSTRAINT users_role_relation_check;
ALTER TABLE users ADD CONSTRAINT users_role_relation_check CHECK (
    (role = 'student' AND "studentId" IS NOT NULL AND "teacherId" IS NULL)
    OR (role = 'teacher' AND "teacherId" IS NOT NULL AND "studentId" IS NULL)
    OR (role = 'dispatcher' AND "studentId" IS NULL AND "teacherId" IS NULL)
);
ALTER TABLE users DROP COLUMN "groupId";
-- Существующие файлы сохраняют прежние ключи, имена и типы.
-- Размер и время загрузки прежней схемой не записывались, поэтому остаются NULL.
CREATE TABLE lesson_files (
    id serial PRIMARY KEY,
    "lessonId" integer NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
    "fileKey" varchar(80) NOT NULL UNIQUE,
    "fileName" varchar(255) NOT NULL,
    "fileType" varchar(50) NOT NULL,
    "sizeBytes" integer CHECK ("sizeBytes" > 0),
    "uploadedAt" timestamptz DEFAULT now()
);
INSERT INTO lesson_files("lessonId","fileKey","fileName","fileType","uploadedAt")
SELECT id, "fileKey", COALESCE("fileName", "fileKey" || '.pdf'),
       COALESCE("fileType", 'application/pdf'), NULL
FROM lessons WHERE "fileKey" IS NOT NULL;
CREATE INDEX lesson_files_lesson_idx ON lesson_files("lessonId");
ALTER TABLE lessons DROP COLUMN "fileKey", DROP COLUMN "fileName", DROP COLUMN "fileType";
COMMIT;
