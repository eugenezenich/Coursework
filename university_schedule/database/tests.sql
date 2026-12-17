-- Запускать после database/init.sql в базе schedule.
-- Проверки не сохраняют тестовые занятия (ROLLBACK).
BEGIN;
SET LOCAL search_path TO public;
DO $$
DECLARE
    rec record;
    actual_constraint text;
    test_id integer;
    shared_file_id integer;
    second_file_id integer;
BEGIN
    -- Профиль студента связан с группой и аккаунтом.
    IF NOT EXISTS (
        SELECT 1 FROM users u JOIN student_group_memberships m ON m."studentId" = u.id
        JOIN student_groups g ON g.id = m."groupId"
        WHERE u.email = 'student@example.test' AND g.id = 1
    ) THEN
        RAISE EXCEPTION 'FAIL: студент не связан с группой';
    END IF;
    RAISE NOTICE 'PASS: профиль студента и группа';
    -- Студент из двух групп разных направлений участвует в обоих.
    IF (SELECT count(DISTINCT g."programId")
        FROM users u JOIN student_group_memberships m ON m."studentId"=u.id
        JOIN student_groups g ON g.id=m."groupId"
        WHERE u.email='student@example.test') <> 2 THEN
        RAISE EXCEPTION 'FAIL: студент не связан с двумя направлениями';
    END IF;
    RAISE NOTICE 'PASS: два направления одного студента';
    BEGIN
        INSERT INTO student_groups(name,"programId") VALUES ('Несуществующее направление',2147483647);
        RAISE EXCEPTION 'FAIL: группа без существующего направления';
    EXCEPTION WHEN foreign_key_violation THEN
        RAISE NOTICE 'PASS: внешний ключ направления';
    END;
    BEGIN
        DELETE FROM study_programs WHERE id=1;
        RAISE EXCEPTION 'FAIL: удалено направление с группами';
    EXCEPTION WHEN foreign_key_violation THEN
        RAISE NOTICE 'PASS: защита используемого направления';
    END;
    -- Дополнительная группа допустима. Дубликат пары ключей запрещён.
    INSERT INTO student_group_memberships("studentId","groupId")
    SELECT id, 3 FROM users WHERE email = 'student@example.test';
    BEGIN
        INSERT INTO student_group_memberships("studentId","groupId")
        SELECT id, 3 FROM users WHERE email = 'student@example.test';
        RAISE EXCEPTION 'FAIL: повторное членство принято';
    EXCEPTION WHEN unique_violation THEN
        RAISE NOTICE 'PASS: повторное членство отклонено';
    END;
    BEGIN
        INSERT INTO student_group_memberships("studentId","groupId")
        SELECT id,2147483647 FROM users WHERE email = 'student@example.test';
        RAISE EXCEPTION 'FAIL: принята несуществующая группа';
    EXCEPTION WHEN foreign_key_violation THEN
        RAISE NOTICE 'PASS: внешний ключ группы студента';
    END;
    -- Пользователи хранятся в одной таблице; неполные данные для входа запрещены.
    BEGIN
        INSERT INTO users(email,name,role)
        VALUES ('invalid@example.test','Тест','student');
        RAISE EXCEPTION 'FAIL: задана только почта без пароля';
    EXCEPTION WHEN check_violation THEN
        RAISE NOTICE 'PASS: согласованность учётных данных';
    END;
    INSERT INTO users(name,role) VALUES ('Тест без аккаунта','teacher');
    BEGIN
        INSERT INTO student_group_memberships("studentId","groupId")
        SELECT id, 1 FROM users WHERE email = 'teacher@example.test';
        RAISE EXCEPTION 'FAIL: преподаватель добавлен в группу как студент';
    EXCEPTION WHEN check_violation THEN
        RAISE NOTICE 'PASS: проверка роли студента';
    END;
    BEGIN
        INSERT INTO lessons(date,"startMinute","endMinute",kind,"groupId","teacherId","roomId","subjectId")
        SELECT '2026-12-19',800,850,'Лекция',1,id,1,1
        FROM users WHERE email='student@example.test';
        RAISE EXCEPTION 'FAIL: студент назначен преподавателем занятия';
    EXCEPTION WHEN check_violation THEN
        RAISE NOTICE 'PASS: проверка роли преподавателя';
    END;
    BEGIN
        UPDATE users SET role='teacher' WHERE email='student@example.test';
        RAISE EXCEPTION 'FAIL: изменена роль участника группы';
    EXCEPTION WHEN check_violation THEN
        RAISE NOTICE 'PASS: защита роли пользователя';
    END;
    -- На 14.12.2026 в 09:00–10:30 уже есть пара группы 1,
    -- преподавателя 1 в аудитории 1 и пара группы 2/преподавателя 2/аудитории 2.
    FOR rec IN SELECT * FROM (VALUES
        ('no_room_overlap', 3, 3, 1),
        ('no_teacher_overlap', 3, 1, 3),
        ('no_group_overlap', 1, 3, 3)
    ) AS cases(expected, gid, tid, rid)
    LOOP
        BEGIN
            INSERT INTO lessons(date,"startMinute","endMinute",kind,"groupId","teacherId","roomId","subjectId")
            VALUES ('2026-12-14',570,600,'Практика',rec.gid,rec.tid,rec.rid,1);
            RAISE EXCEPTION 'FAIL: конфликт % пропущен', rec.expected;
        EXCEPTION WHEN exclusion_violation THEN
            GET STACKED DIAGNOSTICS actual_constraint = CONSTRAINT_NAME;
            IF actual_constraint <> rec.expected THEN
                RAISE EXCEPTION 'FAIL: ожидалось %, получено %', rec.expected, actual_constraint;
            END IF;
            RAISE NOTICE 'PASS: %', actual_constraint;
        END;
    END LOOP;
    -- Соседняя пара: начинается ровно в 10:30, заканчивается в 10:50.
    INSERT INTO lessons(date,"startMinute","endMinute",kind,"groupId","teacherId","roomId","subjectId")
    VALUES ('2026-12-14',630,650,'Практика',1,1,1,1) RETURNING id INTO test_id;
    RAISE NOTICE 'PASS: соседние интервалы разрешены';
    INSERT INTO files("fileKey","fileName","fileType","sizeBytes")
    VALUES ('test-file-1','a.pdf','application/pdf',100) RETURNING id INTO shared_file_id;
    INSERT INTO files("fileKey","fileName","fileType","sizeBytes")
    VALUES ('test-file-2','b.pdf','application/pdf',200) RETURNING id INTO second_file_id;
    INSERT INTO lesson_files("lessonId","fileId")
    VALUES (test_id, shared_file_id), (test_id, second_file_id), (1, shared_file_id);
    IF (SELECT count(*) FROM lesson_files WHERE "lessonId" = test_id) <> 2
       OR (SELECT count(*) FROM lesson_files WHERE "fileId" = shared_file_id) <> 2 THEN
        RAISE EXCEPTION 'FAIL: связь M:N не создана';
    END IF;
    RAISE NOTICE 'PASS: несколько файлов на занятие и несколько занятий на файл';
    BEGIN
        INSERT INTO lesson_files("lessonId","fileId") VALUES (test_id,shared_file_id);
        RAISE EXCEPTION 'FAIL: повторное прикрепление принято';
    EXCEPTION WHEN unique_violation THEN
        RAISE NOTICE 'PASS: уникальность связи';
    END;
    BEGIN
        DELETE FROM files WHERE id=shared_file_id;
        RAISE EXCEPTION 'FAIL: удалён используемый файл';
    EXCEPTION WHEN foreign_key_violation THEN
        RAISE NOTICE 'PASS: используемый файл защищён';
    END;

    -- При изменении времени занятие не должно пересечь существующее.
    BEGIN
        UPDATE lessons SET "startMinute"=600 WHERE id=test_id;
        RAISE EXCEPTION 'FAIL: конфликт при UPDATE пропущен';
    EXCEPTION WHEN exclusion_violation THEN
        RAISE NOTICE 'PASS: конфликт при UPDATE отклонен';
    END;
    -- Некорректное время.
    BEGIN
        INSERT INTO lessons(date,"startMinute","endMinute",kind,"groupId","teacherId","roomId","subjectId")
        VALUES ('2026-12-14',800,700,'Практика',4,4,4,1);
        RAISE EXCEPTION 'FAIL: неверный интервал принят';
    EXCEPTION WHEN check_violation THEN
        RAISE NOTICE 'PASS: неверный интервал отклонен';
    END;
    -- Те же ресурсы в другую дату допустимы.
    INSERT INTO lessons(date,"startMinute","endMinute",kind,"groupId","teacherId","roomId","subjectId")
    VALUES ('2026-12-19',540,630,'Практика',1,1,1,1);
    RAISE NOTICE 'PASS: одинаковое время в другую дату разрешено';
    DELETE FROM lessons WHERE id = test_id;
    IF EXISTS (SELECT 1 FROM lesson_files WHERE "lessonId" = test_id) THEN
        RAISE EXCEPTION 'FAIL: связи занятия не удалены';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM lesson_files WHERE "lessonId"=1 AND "fileId"=shared_file_id)
        OR (SELECT count(*) FROM files WHERE id IN (shared_file_id, second_file_id)) <> 2 THEN
        RAISE EXCEPTION 'FAIL: потеря файла при удалении одной пары';
    END IF;
    RAISE NOTICE 'PASS: удаление занятия устраняет только его связи';
    DELETE FROM lesson_files WHERE "lessonId"=1 AND "fileId"=shared_file_id;
    DELETE FROM files WHERE id=shared_file_id;
    RAISE NOTICE 'PASS: удаление неиспользуемого файла';
END $$;
ROLLBACK;

-- Просмотр расписания с JOIN.
SELECT l.id, l.date, to_char(time '00:00' + l."startMinute" * interval '1 minute','HH24:MI') AS start_time,
       CASE WHEN l."endMinute"=1440 THEN '24:00' ELSE to_char(time '00:00' + l."endMinute" * interval '1 minute','HH24:MI') END AS end_time,
       g.name AS student_group, s.name AS subject, t.name AS teacher, r.name AS room, l.kind
FROM lessons l
JOIN student_groups g ON g.id=l."groupId"
JOIN subjects s ON s.id=l."subjectId"
JOIN users t ON t.id=l."teacherId" AND t.role='teacher'
JOIN rooms r ON r.id=l."roomId"
ORDER BY l.date,l."startMinute",g.name;
