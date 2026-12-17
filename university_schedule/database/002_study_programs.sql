-- Миграция предыдущей структуры с students и lesson_files.
-- Для базы старой версии сначала выполнить 001_students_and_files.sql.
BEGIN;
SET LOCAL search_path TO public;

CREATE TABLE study_programs (
    id serial PRIMARY KEY,
    name varchar(100) NOT NULL UNIQUE
);
ALTER TABLE student_groups
    ADD COLUMN "programId" integer REFERENCES study_programs(id) ON DELETE RESTRICT;

-- Прежняя схема не содержала направлений. Названия и связи следует
-- уточнить по фактическим данным, не присваивая существующим группам вымышленные специальности.
INSERT INTO study_programs(name) VALUES ('Направление не указано');
UPDATE student_groups
SET "programId" = (SELECT id FROM study_programs WHERE name = 'Направление не указано');
ALTER TABLE student_groups ALTER COLUMN "programId" SET NOT NULL;
CREATE INDEX student_groups_program_idx ON student_groups("programId");

COMMIT;
