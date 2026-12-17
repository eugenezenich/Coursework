-- Миграция после 001_students_and_files.sql и 002_study_programs.sql.
-- Сохраняет ID, почту и пароли существующих аккаунтов.
-- Студенты и преподаватели без аккаунтов переносятся в users с отключённым входом.
BEGIN;
SET LOCAL search_path TO public;

ALTER TABLE users ALTER COLUMN email DROP NOT NULL;
ALTER TABLE users ALTER COLUMN "passwordHash" DROP NOT NULL;
ALTER TABLE users ADD CONSTRAINT users_credentials_check
    CHECK ((email IS NULL) = ("passwordHash" IS NULL));

CREATE TEMP TABLE student_id_map (
    old_id integer PRIMARY KEY,
    new_id integer UNIQUE
) ON COMMIT DROP;
CREATE TEMP TABLE teacher_id_map (
    old_id integer PRIMARY KEY,
    new_id integer UNIQUE
) ON COMMIT DROP;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM information_schema.columns
               WHERE table_schema='public' AND table_name='users' AND column_name='studentId') THEN
        INSERT INTO student_id_map
        SELECT s.id, u.id FROM students s LEFT JOIN users u ON u."studentId"=s.id;
        INSERT INTO teacher_id_map
        SELECT t.id, u.id FROM teachers t LEFT JOIN users u ON u."teacherId"=t.id;
    ELSE
        -- Также поддерживается схема, где userId находится в профилях.
        INSERT INTO student_id_map
        SELECT s.id, u.id FROM students s LEFT JOIN users u ON u.id=s."userId" AND u.role='student';
        INSERT INTO teacher_id_map
        SELECT t.id, u.id FROM teachers t LEFT JOIN users u ON u.id=t."userId" AND u.role='teacher';
    END IF;
END $$;

ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_relation_check;
ALTER TABLE users DROP COLUMN IF EXISTS "studentId", DROP COLUMN IF EXISTS "teacherId";

SELECT setval(pg_get_serial_sequence('users', 'id'),
              COALESCE((SELECT max(id) FROM users), 1),
              EXISTS (SELECT 1 FROM users));
UPDATE student_id_map SET new_id=nextval(pg_get_serial_sequence('users','id')) WHERE new_id IS NULL;
UPDATE teacher_id_map SET new_id=nextval(pg_get_serial_sequence('users','id')) WHERE new_id IS NULL;

INSERT INTO users(id,name,role)
SELECT m.new_id,s.name,'student' FROM student_id_map m JOIN students s ON s.id=m.old_id
WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.id=m.new_id);
INSERT INTO users(id,name,role)
SELECT m.new_id,t.name,'teacher' FROM teacher_id_map m JOIN teachers t ON t.id=m.old_id
WHERE NOT EXISTS (SELECT 1 FROM users u WHERE u.id=m.new_id);

-- При отличии имени в профиле от имени аккаунта сохраняется учебное имя.
UPDATE users u SET name=s.name FROM student_id_map m JOIN students s ON s.id=m.old_id WHERE u.id=m.new_id;
UPDATE users u SET name=t.name FROM teacher_id_map m JOIN teachers t ON t.id=m.old_id WHERE u.id=m.new_id;

ALTER TABLE student_group_memberships DROP CONSTRAINT "student_group_memberships_studentId_fkey",
                                      DROP CONSTRAINT student_group_memberships_pkey;
ALTER TABLE lessons DROP CONSTRAINT "lessons_teacherId_fkey", DROP CONSTRAINT no_teacher_overlap;

UPDATE student_group_memberships m SET "studentId"=ids.new_id FROM student_id_map ids WHERE m."studentId"=ids.old_id;
UPDATE lessons l SET "teacherId"=ids.new_id FROM teacher_id_map ids WHERE l."teacherId"=ids.old_id;

ALTER TABLE student_group_memberships
  ADD PRIMARY KEY ("studentId","groupId"),
  ADD FOREIGN KEY ("studentId") REFERENCES users(id) ON DELETE CASCADE;
ALTER TABLE lessons
  ADD FOREIGN KEY ("teacherId") REFERENCES users(id) ON DELETE RESTRICT,
  ADD CONSTRAINT no_teacher_overlap EXCLUDE USING gist (
      date WITH =, "teacherId" WITH =, int4range("startMinute","endMinute",'[)') WITH &&
  );

DROP TABLE students;
DROP TABLE teachers;

-- Проверка роли пользователя по назначению внешнего ключа.
CREATE FUNCTION check_schedule_user_role() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    expected_role text;
    target_id integer;
    actual_role text;
BEGIN
    IF TG_TABLE_NAME = 'lessons' THEN
        expected_role := 'teacher';
        target_id := NEW."teacherId";
    ELSE
        expected_role := 'student';
        target_id := NEW."studentId";
    END IF;
    SELECT role INTO actual_role FROM users WHERE id = target_id FOR SHARE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Пользователь не найден' USING ERRCODE = '23503';
    END IF;
    IF actual_role <> expected_role THEN
        RAISE EXCEPTION 'Для связи требуется роль %', expected_role USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER membership_student_role
BEFORE INSERT OR UPDATE OF "studentId" ON student_group_memberships
FOR EACH ROW EXECUTE FUNCTION check_schedule_user_role();

CREATE TRIGGER lesson_teacher_role
BEFORE INSERT OR UPDATE OF "teacherId" ON lessons
FOR EACH ROW EXECUTE FUNCTION check_schedule_user_role();

CREATE FUNCTION protect_schedule_user_role() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.role IS DISTINCT FROM OLD.role THEN
        IF (NEW.role <> 'teacher' AND EXISTS (SELECT 1 FROM lessons WHERE "teacherId" = OLD.id))
            OR (NEW.role <> 'student' AND EXISTS (SELECT 1 FROM student_group_memberships WHERE "studentId" = OLD.id)) THEN
            RAISE EXCEPTION 'Роль связанного пользователя нельзя изменить' USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NEW;
END $$;

CREATE TRIGGER users_protect_role
BEFORE UPDATE OF role ON users
FOR EACH ROW EXECUTE FUNCTION protect_schedule_user_role();

COMMIT;
