import React, { useEffect, useState, FormEvent } from "react";
import { createRoot } from "react-dom/client";
import "./style.css";
const titles = {
  groups: "Группы",
  teachers: "Преподаватели",
  rooms: "Аудитории",
  subjects: "Дисциплины",
  programs: "Направления",
};
const roles = {
  dispatcher: "Диспетчер",
  teacher: "Преподаватель",
  student: "Студент",
};
type Role = keyof typeof roles;
type Book = keyof typeof titles;
type Row = {
  name: string;
  id: number;
  capacity?: number;
  programId?: number;
  program?: { id: number; name: string };
};
type User = Row & {
  email: string;
  role: Role;
  teacherId: number | null;
  groupId: number | null;
  groupIds?: number[];
  programIds?: number[];
};
type Auth = { user: User; token: string };
type Attachment = {
  id: number;
  fileName: string;
  fileType: string;
  sizeBytes: number | null;
  uploadedAt: string | null;
};
type LibraryFile = Attachment & { lessonCount: number };
type Student = Row & { email: string | null; groupIds: number[] };
const panels = { students: "Студенты", files: "Файлы" };
type Lesson = {
  id: number;
  date: string;
  startMinute: number;
  endMinute: number;
  kind: string;
  group: Row;
  teacher: Row;
  subject: Row;
  room: Row;
  files: Attachment[];
};
type Catalog = Record<Book, Row[]>;
type Editor = { tab: Book; item?: Row } | { tab: "lessons"; item?: Lesson };
const books = Object.keys(titles) as Book[];
const lessonBooks = ["groups", "teachers", "rooms", "subjects"] as const;
const kinds = ["Лекция", "Практика", "Лабораторная"];
const clock = (v: number) =>
  [Math.floor(v / 60), v % 60].map((x) => String(x).padStart(2, "0")).join(":");
const minutes = (s: string) =>
  Number(s.split(":")[0]) * 60 + Number(s.split(":")[1]);
const day = (s: string) =>
  new Date(s + "T12:00").toLocaleDateString("ru-RU", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
const message = (e: unknown) =>
  e instanceof Error ? e.message : "Ошибка запроса";
const session = (): Auth | null =>
  JSON.parse(sessionStorage.getItem("auth") || "null");
async function api<T>(
  path: string,
  method = "GET",
  data?: unknown,
): Promise<T> {
  const headers: Record<string, string> = {};
  if (session()) headers.Authorization = "Bearer " + session()?.token;
  if (data && !(data instanceof FormData))
    headers["Content-Type"] = "application/json";
  const res = await fetch("/api/" + path, {
    method,
    headers,
    body: data instanceof FormData ? data : JSON.stringify(data),
  });
  if (res.status === 401 && session()) {
    sessionStorage.clear();
    location.reload();
  }
  if (!res.ok) throw Error((await res.json()).message);
  return res.json();
}
function Brand() {
  return (
    <div className="brand">
      <b>
        <i />
        <i />
        <i />
      </b>
      Пара
    </div>
  );
}
function Login() {
  const [reg, setReg] = useState(false),
    [groups, setGroups] = useState<Row[]>([]),
    [demo, setDemo] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    api<Row[]>("auth/groups")
      .then(setGroups)
      .catch(() => setError("Сервер недоступен"));
    api<{ demo: boolean }>("auth/mode")
      .then((x) => setDemo(x.demo))
      .catch(() => {});
  }, []);
  async function enter(body: object, register = false) {
    try {
      const result = await api<Auth>(
        register ? "auth/register" : "auth/login",
        "POST",
        body,
      );
      sessionStorage.setItem("auth", JSON.stringify(result));
      location.reload();
    } catch (e) {
      setError(message(e));
    }
  }
  return (
    <main className="login">
      <section className="cover">
        <Brand />
        <div>
          <small>УНИВЕРСИТЕТСКОЕ РАСПИСАНИЕ</small>
          <h1>
            Вся неделя
            <br />
            перед глазами.
          </h1>
        </div>
        <div className="print">
          <div className="orbit" />
          <div className="sun" />
          <div className="paper">
            <strong>09:00</strong>
            <span>Лекция</span>
            <hr />
            Разработка веб-приложений
          </div>
          <div className="slip">Ауд. 101　↗</div>
        </div>
      </section>
      <section className="entry">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const d = Object.fromEntries(form);
            if (reg) {
              const groupIds = form.getAll("groupIds").map(Number);
              if (!groupIds.length)
                return setError("Выберите хотя бы одну группу");
              enter({ ...d, groupIds }, true);
            } else enter(d);
          }}
        >
          <Brand />
          <h2>{reg ? "Регистрация" : "Вход в расписание"}</h2>
          <p>
            {reg
              ? "Создайте аккаунт студента"
              : "Введите почту и пароль от аккаунта"}
          </p>
          {reg && (
            <>
              <label>
                Имя и фамилия
                <input
                  name="name"
                  required
                  minLength={2}
                  maxLength={100}
                  pattern=".*\S.*"
                />
              </label>
              <fieldset className="group-picker">
                <legend>Учебные группы</legend>
                {groups.map((group) => (
                  <label key={group.id}>
                    <input type="checkbox" name="groupIds" value={group.id} />
                    {group.name}
                    {group.program ? " — " + group.program.name : ""}
                  </label>
                ))}
              </fieldset>
            </>
          )}
          <label>
            Электронная почта
            <input
              type="email"
              name="email"
              placeholder="name@example.ru"
              maxLength={120}
              required
            />
          </label>
          <label>
            Пароль
            <input
              type="password"
              name="password"
              placeholder="От 8 символов"
              minLength={8}
              maxLength={100}
              required
            />
          </label>
          {error && <p className="error">{error}</p>}
          <button className="primary">
            {reg ? "Создать аккаунт" : "Войти"}　→
          </button>
          <button
            type="button"
            className="link"
            onClick={() => {
              setReg(!reg);
              setError("");
            }}
          >
            {reg ? "У меня уже есть аккаунт" : "Зарегистрироваться как студент"}
          </button>
          {demo && !reg && (
            <div className="demo">
              Быстрый вход в деморежиме
              <div>
                {Object.entries(roles).map(([k, v]) => (
                  <button
                    type="button"
                    key={k}
                    onClick={() =>
                      enter({
                        email: k + "@example.test",
                        password: "Schedule2026!",
                      })
                    }
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>
          )}
        </form>
      </section>
    </main>
  );
}
function opts(list: Row[]) {
  return list.map((x) => (
    <option key={x.id} value={x.id}>
      {x.name}
      {x.program ? " — " + x.program.name : ""}
    </option>
  ));
}
const empty = {
  q: "",
  groupId: "",
  mine: "",
  programId: "",
  teacherId: "",
  roomId: "",
  date: "",
};
function Dashboard({ user: u, token }: Auth) {
  const admin = u.role === "dispatcher";

  const personal = {
    ...empty,
    mine: u.role === "student" ? "true" : "",
    teacherId: String(u.teacherId || ""),
  };
  const [catalog, setCatalog] = useState<Catalog>({
      groups: [],
      teachers: [],
      rooms: [],
      subjects: [],
      programs: [],
    }),
    [panel, setPanel] = useState<keyof typeof panels | null>(null),
    [students, setStudents] = useState<Student[]>([]),
    [tab, setTab] = useState<Book | "lessons">("lessons"),
    [filters, setFilters] = useState(personal),
    [page, setPage] = useState(1),
    [version, refresh] = useState(0);
  const [result, setResult] = useState<{ items: Lesson[]; total: number }>({
      items: [],
      total: 0,
    }),
    [editor, edit] = useState<Editor | null>(null),
    [error, fail] = useState(""),
    [busy, setBusy] = useState(false),
    [notice, notify] = useState("");
  const [storedFiles, setStoredFiles] = useState<LibraryFile[]>([]);
  useEffect(() => {
    let live = true;
    if (admin && panel === "students")
      api<Student[]>("students")
        .then((rows) => {
          if (live) setStudents(rows);
        })
        .catch((e) => {
          if (live) fail(message(e));
        });
    api<Catalog>("catalog")
      .then((rows) => {
        if (live) setCatalog(rows);
      })
      .catch((e) => fail(message(e)));
    if (u.role !== "student")
      api<LibraryFile[]>("files")
        .then((rows) => {
          if (live) setStoredFiles(rows);
        })
        .catch((e) => fail(message(e)));
    return () => {
      live = false;
    };
  }, [version, panel]);
  useEffect(() => {
    let live = true;
    const params = new URLSearchParams({ page: String(page), size: "8" });
    Object.entries(filters).forEach(([k, v]) => {
      if (v) params.set(k, v);
    });
    const timer = setTimeout(
      () =>
        api<typeof result>("lessons?" + params)
          .then((x) => {
            if (live) {
              setResult(x);
              if (page > 1 && !x.items.length) setPage(1);
            }
          })
          .catch((e) => {
            if (live) fail(message(e));
          }),
      120,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [filters, page, version]);
  useEffect(() => {
    if (notice) {
      const timer = setTimeout(() => notify(""), 3000);
      return () => clearTimeout(timer);
    }
  }, [notice]);
  const filter = (v: Partial<typeof empty>) => {
    setFilters({ ...filters, ...v });
    setPage(1);
  };
  function open(v: Editor | null) {
    fail("");
    edit(v);
  }
  async function change(url: string, method: string, data?: unknown) {
    setBusy(true);
    fail("");
    try {
      await api(url, method, data);
      edit(null);
      refresh((x) => x + 1);
      notify(
        method === "DELETE"
          ? url.includes("/files/")
            ? "Файл отсоединён от занятия"
            : "Запись удалена"
          : "Изменения сохранены",
      );
    } catch (e) {
      fail(message(e));
    } finally {
      setBusy(false);
    }
  }
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editor) return;
    const d = Object.fromEntries(new FormData(e.currentTarget)) as Record<
      string,
      string
    >;
    const id = editor.item?.id;
    const url =
      (editor.tab === "lessons" ? "lessons" : "catalog/" + editor.tab) +
      (id ? "/" + id : "");
    const method = id ? "PUT" : "POST";
    if (editor.tab !== "lessons") {
      if (!d.name.trim()) return fail("Введите название");
      return change(url, method, {
        name: d.name.trim(),
        capacity: d.capacity ? Number(d.capacity) : undefined,
        programId: d.programId ? Number(d.programId) : undefined,
      });
    }
    const startMinute = minutes(d.start),
      endMinute = d.end === "00:00" ? 1440 : minutes(d.end);
    if (startMinute >= endMinute)
      return fail("Конец пары должен быть позже начала.");
    change(url, method, {
      date: d.date,
      kind: d.kind,
      startMinute,
      endMinute,
      groupId: +d.groups,
      teacherId: +d.teachers,
      subjectId: +d.subjects,
      roomId: +d.rooms,
    });
  }
  async function download(l: Lesson, file: Attachment) {
    try {
      const r = await fetch("/api/lessons/" + l.id + "/files/" + file.id, {
        headers: { Authorization: "Bearer " + token },
      });
      if (!r.ok) throw Error("Не удалось скачать файл");
      const a = document.createElement("a");
      a.href = URL.createObjectURL(await r.blob());
      a.download = file.fileName;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e) {
      fail(message(e));
    }
  }
  const l = editor?.tab === "lessons" ? editor.item : undefined;
  const active = tab === "lessons" && !panel;
  return (
    <div className="layout">
      <aside>
        <Brand />
        <nav>
          <button
            className={active ? "selected" : ""}
            onClick={() => {
              setPanel(null);
              setTab("lessons");
              filter(empty);
              fail("");
            }}
          >
            ▦　Расписание
          </button>
          {!admin && (
            <button onClick={() => filter(personal)}>☆　Мои пары</button>
          )}
          {admin && (
            <>
              {(["students", "files"] as const).map((key) => (
                <button
                  key={key}
                  className={panel === key ? "selected" : ""}
                  onClick={() => {
                    setPanel(key);
                    fail("");
                  }}
                >
                  {key === "students" ? "◉" : "▧"}　{panels[key]}
                </button>
              ))}
              <small>СПРАВОЧНИКИ</small>
              {books.map((b, i) => (
                <button
                  key={b}
                  className={!panel && tab === b ? "selected" : ""}
                  onClick={() => {
                    setPanel(null);
                    setTab(b);
                    fail("");
                  }}
                >
                  {["◎", "◇", "▤", "▥", "▣"][i]}　{titles[b]}
                </button>
              ))}
            </>
          )}
        </nav>
        <footer>
          <strong>{u.name}</strong>
          <p>{roles[u.role]}</p>
          <button
            onClick={() => {
              sessionStorage.removeItem("auth");
              location.reload();
            }}
          >
            Выйти　↗
          </button>
        </footer>
      </aside>
      <main className="content">
        <header>
          <div>
            <small>УЧЕБНЫЙ ПОРТАЛ</small>
            <h1>
              {panel
                ? panels[panel]
                : tab === "lessons"
                  ? "Расписание"
                  : titles[tab]}
            </h1>
          </div>
          {admin && !panel && (
            <button className="primary" onClick={() => open({ tab })}>
              ＋　{active ? "Добавить пару" : "Добавить"}
            </button>
          )}
        </header>
        {error && !editor && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {notice && <div className="toast">{notice}</div>}
        {panel === "students" ? (
          <section className="directory">
            <p>
              Выберите одну или несколько групп для каждого студента.
              Направление определяется по группе.
            </p>
            {students.length === 0 && <p>Студентов пока нет.</p>}
            {students.map((student) => (
              <form
                className="directory-row"
                key={student.id + "-" + student.groupIds.join(",")}
                onSubmit={(e) => {
                  e.preventDefault();
                  const groupIds = new FormData(e.currentTarget)
                    .getAll("groupIds")
                    .map(Number);
                  if (!groupIds.length)
                    return fail("Выберите хотя бы одну группу.");
                  change("students/" + student.id + "/groups", "PUT", {
                    groupIds,
                  });
                }}
              >
                <div>
                  <strong>{student.name}</strong>
                  <span>{student.email}</span>
                </div>
                <fieldset>
                  <legend>Учебные группы</legend>
                  {catalog.groups.map((g) => (
                    <label key={g.id}>
                      <input
                        type="checkbox"
                        name="groupIds"
                        value={g.id}
                        defaultChecked={student.groupIds.includes(g.id)}
                      />
                      {g.name} · {g.program?.name}
                    </label>
                  ))}
                </fieldset>
                <button className="primary" disabled={busy}>
                  Сохранить
                </button>
              </form>
            ))}
          </section>
        ) : panel === "files" ? (
          <section className="directory">
            <p>Файл можно удалить, когда он отсоединён от всех занятий.</p>
            {!storedFiles.length && (
              <p>
                Файлов пока нет. Откройте расписание и добавьте PDF к занятию.
              </p>
            )}
            {storedFiles.map((f) => (
              <div key={f.id} className="directory-row">
                <div>
                  <strong>{f.fileName}</strong>
                  <span>
                    № {f.id} · PDF
                    {f.sizeBytes != null
                      ? " · " + f.sizeBytes.toLocaleString("ru-RU") + " байт"
                      : ""}
                    {f.uploadedAt
                      ? " · " +
                        new Date(f.uploadedAt).toLocaleDateString("ru-RU")
                      : ""}
                  </span>
                </div>
                <span>Занятий — {f.lessonCount}</span>
                <button
                  disabled={busy || f.lessonCount > 0}
                  onClick={() =>
                    confirm(
                      "Удалить файл «" + f.fileName + "» из хранилища?",
                    ) && change("files/" + f.id, "DELETE")
                  }
                >
                  Удалить
                </button>
              </div>
            ))}
          </section>
        ) : tab === "lessons" ? (
          <>
            <section className="filters">
              <input
                type="search"
                aria-label="Поиск"
                placeholder="Поиск по расписанию"
                value={filters.q}
                onChange={(e) => filter({ q: e.target.value })}
              />
              <input
                type="date"
                aria-label="Дата"
                value={filters.date}
                onChange={(e) => filter({ date: e.target.value })}
              />
              {(["programs", "groups", "teachers", "rooms"] as const).map(
                (b, i) => {
                  const k = (
                    ["programId", "groupId", "teacherId", "roomId"] as const
                  )[i];
                  return (
                    <select
                      key={b}
                      aria-label={titles[b]}
                      value={
                        b === "groups" && filters.mine ? "mine" : filters[k]
                      }
                      onChange={(e) =>
                        b === "groups"
                          ? filter(
                              e.target.value === "mine"
                                ? { groupId: "", mine: personal.mine }
                                : { groupId: e.target.value, mine: "" },
                            )
                          : b === "programs"
                            ? filter({ programId: e.target.value, groupId: "" })
                            : filter({ [k]: e.target.value })
                      }
                    >
                      <option value="">Все {titles[b].toLowerCase()}</option>
                      {b === "groups" && u.role === "student" && (
                        <option value="mine">Мои группы</option>
                      )}
                      {opts(
                        b === "groups" && filters.programId
                          ? catalog.groups.filter(
                              (g) => String(g.programId) === filters.programId,
                            )
                          : catalog[b],
                      )}
                    </select>
                  );
                },
              )}
              <button className="link" onClick={() => filter(empty)}>
                Сбросить
              </button>
            </section>
            <div className="count">
              Найдено занятий　<b>{result.total}</b>
            </div>
            {!result.items.length && (
              <div className="blank">
                Занятий нет. Выберите другую дату или сбросьте фильтры.
              </div>
            )}
            {result.items.map((x, i) => {
              const can = admin || x.teacher.id === u.teacherId;
              const url = "lessons/" + x.id + "/files";
              return (
                <React.Fragment key={x.id}>
                  {result.items[i - 1]?.date !== x.date && (
                    <h3>{day(x.date)}</h3>
                  )}
                  <article>
                    <div className="time">
                      <strong>{clock(x.startMinute)}</strong>
                      <span>{clock(x.endMinute)}</span>
                    </div>
                    <div className="subject">
                      <div>
                        <em className={"kind" + kinds.indexOf(x.kind)}>
                          {x.kind}
                        </em>{" "}
                        <span title={x.group.program?.name}>
                          {x.group.name} · {x.group.program?.name}
                        </span>
                      </div>
                      <strong>{x.subject.name}</strong>
                      <span>{x.teacher.name}</span>
                    </div>
                    <div className="room">Ауд. {x.room.name}</div>
                    <div className="actions">
                      {x.files.map((file) => (
                        <div className="attachment" key={file.id}>
                          <button
                            title={file.fileName}
                            onClick={() => download(x, file)}
                          >
                            ↓ {file.fileName}
                          </button>
                          {can && (
                            <button
                              title={"Убрать из занятия " + file.fileName}
                              onClick={() =>
                                confirm("Убрать материал из этого занятия?") &&
                                change(url + "/" + file.id, "DELETE")
                              }
                            >
                              ×
                            </button>
                          )}
                        </div>
                      ))}
                      {can && (
                        <>
                          <label className="file">
                            + PDF
                            <input
                              type="file"
                              accept=".pdf,application/pdf"
                              hidden
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.target.value = "";
                                if (!f) return;
                                if (
                                  f.size > 5242880 ||
                                  f.type !== "application/pdf" ||
                                  !/\.pdf$/i.test(f.name)
                                )
                                  return fail("Выберите PDF до 5 МБ");
                                const d = new FormData();
                                d.append("file", f);
                                change(url, "POST", d);
                              }}
                            />
                          </label>
                          {storedFiles.some(
                            (file) =>
                              !x.files.some(
                                (attached) => attached.id === file.id,
                              ),
                          ) && (
                            <select
                              className="reuse-file"
                              aria-label="Прикрепить существующий PDF"
                              value=""
                              onChange={(e) => {
                                if (e.target.value)
                                  change(url + "/" + e.target.value, "POST");
                              }}
                            >
                              <option value="">Из файлов</option>
                              {storedFiles
                                .filter(
                                  (file) =>
                                    !x.files.some(
                                      (attached) => attached.id === file.id,
                                    ),
                                )
                                .map((file) => (
                                  <option key={file.id} value={file.id}>
                                    {file.fileName} · № {file.id}
                                  </option>
                                ))}
                            </select>
                          )}
                        </>
                      )}
                      {admin && (
                        <button
                          onClick={() => open({ tab: "lessons", item: x })}
                        >
                          Изменить
                        </button>
                      )}
                    </div>
                  </article>
                </React.Fragment>
              );
            })}
            {result.total > 8 && (
              <div className="pager">
                <button disabled={page === 1} onClick={() => setPage(page - 1)}>
                  ← Назад
                </button>
                {page} / {Math.ceil(result.total / 8)}
                <button
                  disabled={page * 8 >= result.total}
                  onClick={() => setPage(page + 1)}
                >
                  Далее →
                </button>
              </div>
            )}
          </>
        ) : (
          <section className="rows">
            {catalog[tab].map((row) => (
              <article key={row.id}>
                <strong>{row.name}</strong>
                {row.capacity && <span>{row.capacity} мест</span>}
                {row.program && <span>{row.program.name}</span>}
                <button onClick={() => open({ tab, item: row })}>
                  Изменить
                </button>
              </article>
            ))}
          </section>
        )}
      </main>
      {editor && (
        <div
          className="shade"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget && !busy) open(null);
          }}
        >
          <form role="dialog" className="modal" onSubmit={save}>
            <div className="top">
              <h2>
                {editor.item ? "Изменить" : "Добавить"}{" "}
                {editor.tab === "lessons" ? "пару" : "запись"}
              </h2>
              <button
                type="button"
                aria-label="Закрыть"
                onClick={() => open(null)}
              >
                ×
              </button>
            </div>
            {editor.tab === "lessons" ? (
              <>
                <div className="two">
                  <label>
                    Дата
                    <input
                      name="date"
                      type="date"
                      required
                      defaultValue={
                        l?.date ||
                        filters.date ||
                        new Date().toLocaleDateString("sv-SE")
                      }
                    />
                  </label>
                  <label>
                    Вид занятия
                    <select name="kind" defaultValue={l?.kind}>
                      {kinds.map((k) => (
                        <option key={k}>{k}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Начало
                    <input
                      name="start"
                      type="time"
                      required
                      defaultValue={clock(l?.startMinute ?? 540)}
                    />
                  </label>
                  <label>
                    Конец
                    <input
                      name="end"
                      type="time"
                      required
                      defaultValue={clock((l?.endMinute ?? 630) % 1440)}
                    />
                  </label>
                </div>
                {lessonBooks.map((b, i) => (
                  <label key={b}>
                    {["Группа", "Преподаватель", "Аудитория", "Дисциплина"][i]}
                    <select
                      name={b}
                      required
                      defaultValue={
                        [
                          l?.group.id || filters.groupId,
                          l?.teacher.id || filters.teacherId,
                          l?.room.id || filters.roomId,
                          l?.subject.id || "",
                        ][i]
                      }
                    >
                      <option value="">Выберите из списка</option>
                      {opts(catalog[b])}
                    </select>
                  </label>
                ))}
              </>
            ) : (
              <>
                <label>
                  {editor.tab === "teachers" ? "ФИО" : "Название"}
                  <input
                    name="name"
                    required
                    maxLength={100}
                    defaultValue={editor.item?.name}
                  />
                </label>
                {editor.tab === "groups" && (
                  <label>
                    Направление подготовки
                    <select
                      name="programId"
                      required
                      defaultValue={editor.item?.programId ?? ""}
                    >
                      <option value="">Выберите направление</option>
                      {opts(catalog.programs)}
                    </select>
                  </label>
                )}
                {editor.tab === "rooms" && (
                  <label>
                    Количество мест
                    <input
                      type="number"
                      name="capacity"
                      min={1}
                      max={10000}
                      required
                      defaultValue={editor.item?.capacity}
                    />
                  </label>
                )}
              </>
            )}
            {error && (
              <p className="error" role="alert">
                {error}
              </p>
            )}
            <div className="top">
              {editor.item && (
                <button
                  type="button"
                  className="danger"
                  disabled={busy}
                  onClick={() => {
                    if (confirm("Удалить запись?"))
                      change(
                        (editor.tab === "lessons"
                          ? "lessons"
                          : "catalog/" + editor.tab) +
                          "/" +
                          editor.item!.id,
                        "DELETE",
                      );
                  }}
                >
                  Удалить
                </button>
              )}
              <button disabled={busy} className="primary">
                Сохранить
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
const auth = session();
createRoot(document.getElementById("root")!).render(
  auth ? <Dashboard {...auth} /> : <Login />,
);
