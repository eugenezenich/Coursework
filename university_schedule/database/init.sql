-- Расписание вуза — PostgreSQL 15+ (совместимо с TypeORM проекта).
-- Выполнить в новой пустой базе schedule, схема public.
-- Тестовые аккаунты: dispatcher@example.test, teacher@example.test,
-- student@example.test. Пароль каждого: Schedule2026! (только для разработки).
-- Время хранится в минутах от начала суток: 540 = 09:00.
BEGIN;
SET LOCAL search_path TO public;
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Независимые учётные записи
CREATE TABLE users (
    id serial PRIMARY KEY,
    email varchar(120) UNIQUE,
    "passwordHash" varchar(200),
    name varchar(100) NOT NULL,
    role varchar(15) NOT NULL DEFAULT 'student',
    CONSTRAINT users_role_check CHECK (role IN ('dispatcher','teacher','student')),
    CONSTRAINT users_credentials_check CHECK ((email IS NULL) = ("passwordHash" IS NULL))
);

-- Направления подготовки
CREATE TABLE study_programs (
    id serial PRIMARY KEY,
    name varchar(100) NOT NULL UNIQUE
);

-- 1. Учебные группы
CREATE TABLE student_groups (
    id serial PRIMARY KEY,
    name varchar(100) NOT NULL UNIQUE,
    "programId" integer NOT NULL REFERENCES study_programs(id) ON DELETE RESTRICT
);

-- 3. Аудитории
CREATE TABLE rooms (
    id serial PRIMARY KEY,
    name varchar(100) NOT NULL UNIQUE,
    capacity integer NOT NULL CHECK (capacity > 0)
);

-- 4. Дисциплины
CREATE TABLE subjects (
    id serial PRIMARY KEY,
    name varchar(100) NOT NULL UNIQUE
);

-- Связь студентов и учебных групп M:N
CREATE TABLE student_group_memberships (
    "studentId" integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    "groupId" integer NOT NULL REFERENCES student_groups(id) ON DELETE RESTRICT,
    PRIMARY KEY ("studentId", "groupId")
);

-- 7. Занятия
CREATE TABLE lessons (
    id serial PRIMARY KEY,
    date date NOT NULL,
    "startMinute" integer NOT NULL,
    "endMinute" integer NOT NULL,
    kind varchar(20) NOT NULL CHECK (kind IN ('Лекция','Практика','Лабораторная')),
    "groupId" integer NOT NULL REFERENCES student_groups(id) ON DELETE RESTRICT,
    "teacherId" integer NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    "roomId" integer NOT NULL REFERENCES rooms(id) ON DELETE RESTRICT,
    "subjectId" integer NOT NULL REFERENCES subjects(id) ON DELETE RESTRICT,
    CONSTRAINT lesson_time_check CHECK (
        "startMinute" >= 0 AND "endMinute" <= 1440 AND "startMinute" < "endMinute"
    ),
    -- [) означает включенное начало и исключенный конец интервала.
    -- Ограничения работают при INSERT и UPDATE, в том числе при конкуренции.
    CONSTRAINT no_room_overlap EXCLUDE USING gist (
        date WITH =, "roomId" WITH =,
        int4range("startMinute", "endMinute", '[)') WITH &&
    ),
    CONSTRAINT no_teacher_overlap EXCLUDE USING gist (
        date WITH =, "teacherId" WITH =,
        int4range("startMinute", "endMinute", '[)') WITH &&
    ),
    CONSTRAINT no_group_overlap EXCLUDE USING gist (
        date WITH =, "groupId" WITH =,
        int4range("startMinute", "endMinute", '[)') WITH &&
    )
);

-- Файлы хранятся независимо от занятий
CREATE TABLE files (
    id serial PRIMARY KEY,
    "fileKey" varchar(80) NOT NULL UNIQUE,
    "fileName" varchar(255) NOT NULL,
    "fileType" varchar(50) NOT NULL,
    "sizeBytes" integer CHECK ("sizeBytes" > 0),
    "uploadedAt" timestamptz DEFAULT now()
);

-- Связь занятий и файлов M:N
CREATE TABLE lesson_files (
    "lessonId" integer NOT NULL REFERENCES lessons(id) ON DELETE CASCADE,
    "fileId" integer NOT NULL REFERENCES files(id) ON DELETE RESTRICT,
    PRIMARY KEY ("lessonId", "fileId")
);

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

-- Демонстрационные данные: 14–18 декабря 2026 года.
-- Названия направлений и распределение групп приведены для демонстрации.
INSERT INTO study_programs(name) VALUES
    ('Прикладная математика и информатика'),
    ('Программная инженерия');
INSERT INTO student_groups(name,"programId") VALUES
    ('02361-ДБ',1),
    ('02362-ДБ',2),
    ('02351-ДБ',1),
    ('02352-ДБ',2);
-- Учителя без данных для входа хранятся как пользователи роли teacher.
INSERT INTO users(email,"passwordHash",name,role) VALUES
    ('teacher@example.test','1ff7f5dbf9bff55f430c4d38cc0cd673:ead74cf541db1a5bb37a519bab6377a9bd1b15d6715089a376b8a4048d5ffec6157d3d139435e749733375a7a1b8211b2ef3441392bdfa518774439d98db31e4','Иванов Алексей Сергеевич','teacher'),
    (NULL,NULL,'Петрова Мария Игоревна','teacher'),
    (NULL,NULL,'Смирнов Дмитрий Олегович','teacher'),
    (NULL,NULL,'Соколова Анна Викторовна','teacher'),
    ('dispatcher@example.test','40ca0166e337b8fbe8d13bc16971b5b0:90cf0df5cd46a2c8b6c27d3ce73c4622c4494101aa351285e1328d8ed8902b8c45283ba0e55c881393970283164d170dc228077754c52a781709e374be844e54','Диспетчер','dispatcher'),
    ('student@example.test','f90c99b6a68a4cab388b08a3608c965d:d129e1983ca99bd829e5610776d27d22ee0152dead8fe1fa9663acf2fb01e6903abad0f6cc675ee749b17a4a38a5a0710ad8d518ad784d6d2dc82d0404066ee0','Студент','student');
INSERT INTO rooms(name,capacity) VALUES
    ('101',30),
    ('204',45),
    ('305',25),
    ('402',60);
INSERT INTO subjects(name) VALUES
    ('Разработка веб-приложений'),
    ('Базы данных'),
    ('Дискретная математика'),
    ('Компьютерные сети'),
    ('Программирование');
INSERT INTO student_group_memberships("studentId","groupId") VALUES (6,1),(6,2);
INSERT INTO lessons(date,"startMinute","endMinute",kind,"groupId","teacherId","roomId","subjectId") VALUES
('2026-12-14',540,630,'Лекция',1,1,1,1),
    ('2026-12-14',540,630,'Практика',2,2,2,2),
    ('2026-12-14',650,740,'Лабораторная',1,2,3,2),
    ('2026-12-14',760,850,'Лекция',1,3,2,3),
    ('2026-12-15',540,630,'Практика',2,1,1,1),
    ('2026-12-15',650,740,'Лекция',3,4,4,4),
    ('2026-12-16',540,630,'Лекция',1,4,3,4),
    ('2026-12-16',650,740,'Практика',1,1,1,5),
    ('2026-12-17',540,630,'Лекция',4,3,2,3),
    ('2026-12-17',650,740,'Лабораторная',2,2,3,2),
    ('2026-12-18',540,630,'Практика',3,1,1,5),
    ('2026-12-18',650,740,'Лекция',1,2,4,2);

-- Индексы для выборок расписания и внешних ключей.
CREATE INDEX lessons_date_idx ON lessons(date, "startMinute");
CREATE INDEX lessons_group_date_idx ON lessons("groupId", date, "startMinute");
CREATE INDEX lessons_teacher_date_idx ON lessons("teacherId", date, "startMinute");
CREATE INDEX lessons_room_date_idx ON lessons("roomId", date, "startMinute");
CREATE INDEX lessons_subject_idx ON lessons("subjectId");
CREATE INDEX student_groups_program_idx ON student_groups("programId");
CREATE INDEX memberships_group_idx ON student_group_memberships("groupId");
CREATE INDEX lesson_files_file_idx ON lesson_files("fileId");
COMMIT;
