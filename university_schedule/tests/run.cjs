const { localAgent, localFetch } = require("./http.cjs");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { PGlite } = require("@electric-sql/pglite");
const { btree_gist } = require("@electric-sql/pglite/contrib/btree_gist");
const port = Number(process.env.TEST_PORT || 39801),
  url = "http://127.0.0.1:" + port + "/api/";
const folder = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "para-"));
let agent,
  app,
  connection,
  count = 0;
const pdf = fs.readFileSync("tests/example.pdf");
async function request(method, route, status, token, data) {
  const h = {};
  if (token) h.Authorization = "Bearer " + token;
  if (data && !(data instanceof FormData)) {
    h["Content-Type"] = "application/json";
    data = JSON.stringify(data);
  }
  const res = await localFetch(agent, url + route, {
    method,
    headers: h,
    body: data,
  });
  const value = res.headers.get("content-type")?.includes("pdf")
    ? Buffer.from(await res.arrayBuffer())
    : await res.json();
  assert.equal(
    res.status,
    status,
    route + " " + JSON.stringify(value).slice(0, 160),
  );
  console.log(++count, method, route, status);
  return value;
}
function file(b = pdf, name = "pair.pdf", type = "application/pdf") {
  const form = new FormData();
  form.append("file", new Blob([b], { type }), name);
  return form;
}
async function run() {
  const db = await PGlite.create({ extensions: { btree_gist } });
  await db.exec(fs.readFileSync("database/init.sql", "utf8"));
  const result = await db.exec(fs.readFileSync("database/tests.sql", "utf8"));
  assert.equal(result.at(-1).rows.length, 12);
  await db.close();
  process.env.UPLOAD_DIR = folder;
  process.argv.push("--demo");
  ({ app, db: connection } = await require("../dist/main").createApplication());
  agent = localAgent(app.getHttpServer());
  const get = (p, t, s = 200) => request("GET", p, s, t);
  await get("docs-json");
  await get("lessons", null, 401);
  const login = async (role) =>
    (
      await request("POST", "auth/login", 201, null, {
        email: role + "@example.test",
        password: "Schedule2026!",
      })
    ).token;
  const a = await login("dispatcher"),
    t = await login("teacher"),
    s = await login("student");
  const user = {
    name: "Анна",
    email: "demo@example.test",
    password: "Pass12345",
    groupIds: [1, 2],
  };
  await request("POST", "auth/register", 400, null, {
    ...user,
    role: "dispatcher",
  });
  const reg = await request("POST", "auth/register", 201, null, user);
  assert.equal(reg.user.role, "student");
  assert.deepEqual(reg.user.groupIds, user.groupIds);
  assert.deepEqual(reg.user.programIds, [1, 2]);
  assert.equal(reg.user.studentId, reg.user.id);
  const registeredLogin = await request("POST", "auth/login", 201, null, {
    email: user.email,
    password: user.password,
  });
  assert.equal(registeredLogin.user.studentId, reg.user.studentId);
  assert.deepEqual(registeredLogin.user.groupIds, user.groupIds);
  assert.deepEqual(registeredLogin.user.programIds, [1, 2]);
  await request("POST", "auth/register", 409, null, {
    ...user,
    email: "wronggroup@example.test",
    groupIds: [1, 2147483647],
  });
  await get("catalog", reg.token);
  await get("students", s, 403);
  await get("students", t, 403);
  const roster = await get("students", a);
  assert.ok(roster.every((x) => !("passwordHash" in x)));
  assert.deepEqual(roster.find((x) => x.id === reg.user.id).groupIds, [1, 2]);
  const membership = "students/" + reg.user.id + "/groups";
  await request("PUT", membership, 403, s, { groupIds: [1] });
  await request("PUT", "students/1/groups", 404, a, { groupIds: [1] });
  await request("PUT", membership, 400, a, { groupIds: [] });
  await request("PUT", membership, 400, a, { groupIds: [1, 1] });
  await request("PUT", membership, 409, a, { groupIds: [1, 2147483647] });
  assert.equal((await get("lessons?mine=true", reg.token)).total, 9);
  await request("PUT", membership, 200, a, { groupIds: [2] });
  assert.equal((await get("lessons?mine=true", reg.token)).total, 3);
  assert.equal(
    (await get("lessons?mine=true&programId=1", reg.token)).total,
    0,
  );
  await request("PUT", membership, 200, a, { groupIds: [1, 2] });
  assert.equal(
    (await get("lessons?mine=true&programId=1", reg.token)).total,
    6,
  );
  assert.equal((await get("lessons?mine=true", t)).total, 4);
  await get("lessons?programId=0", s, 400);
  await get("lessons?mine=true", a, 400);
  await request("DELETE", "catalog/teachers/1", 409, a);
  const teacherCatalog = (await get("catalog", reg.token)).teachers;
  assert.ok(teacherCatalog.every((x) => !x.email && !x.passwordHash));
  await request("PUT", "catalog/teachers/" + reg.user.id, 404, a, {
    name: "Не преподаватель",
  });
  await request("DELETE", "catalog/teachers/" + reg.user.id, 404, a);

  await request("POST", "auth/register", 409, null, user);
  await request("POST", "auth/login", 401, null, {
    email: user.email,
    password: "badpass1",
  });
  assert.equal((await get("lessons", s)).total, 12);
  assert.equal((await get("lessons?groupIds=1,2", s)).total, 9);
  assert.equal((await get("lessons?page=2&size=8", t)).items.length, 4);
  assert.equal(
    (await get("lessons?groupId=1&date=2026-12-14&q=данных", a)).total,
    1,
  );
  await get("lessons?page=0", a, 400);
  const p = {
    date: "2026-12-14",
    startMinute: 570,
    endMinute: 600,
    groupId: 3,
    teacherId: 3,
    roomId: 3,
    subjectId: 1,
    kind: "Лекция",
  };
  const add = (data, code = 409, token = a) =>
    request("POST", "lessons", code, token, { ...p, ...data });
  await add({}, 403, s);
  await add({ teacherId: reg.user.id }, 400, a);
  await add({}, 403, t);
  await add({ endMinute: 100 }, 400);
  for (const [k, st] of [
    ["roomId", "Аудитория"],
    ["groupId", "группы"],
    ["teacherId", "преподавателя"],
  ])
    assert.ok((await add({ [k]: 1 })).message.includes(st));
  const { id } = await add({}, 201);
  assert.ok(id);
  await request("PUT", "lessons/" + id, 409, a, { ...p, roomId: 1 });
  await request("PUT", "lessons/" + id, 200, a, { ...p, endMinute: 620 });
  await request("DELETE", "lessons/" + id, 200, a);
  await request("DELETE", "lessons/" + id, 404, a);
  for (const b of ["groups", "rooms", "teachers", "subjects", "programs"]) {
    const route = "catalog/" + b;
    const data = {
      name: "Тест",
      ...(b === "rooms" ? { capacity: 22 } : {}),
      ...(b === "groups" ? { programId: 1 } : {}),
    };
    const item = await request("POST", route, 201, a, data);
    assert.ok(item.id);
    await request("PUT", route + "/" + item.id, 200, a, {
      ...data,
      name: "Тест 2",
    });
    await request("DELETE", route + "/" + item.id, 200, a);
  }
  await request("DELETE", "catalog/groups/1", 409, a);
  const route = "lessons/1/files";
  await request("POST", route, 403, s, file());
  await request("POST", "lessons/2/files", 403, t, file());
  await request("POST", route, 400, t, file("oops"));
  await request("POST", route, 413, t, file(Buffer.alloc(5242881)));
  const first = await request("POST", route, 201, t, file());
  const second = await request("POST", route, 201, t, file(pdf, "second.pdf"));
  assert.notEqual(first.id, second.id);
  assert.equal(first.sizeBytes, pdf.length);
  assert.equal(second.fileName, "second.pdf");
  assert.deepEqual(await get(route + "/" + first.id, s), pdf);
  assert.deepEqual(await get(route + "/" + second.id, s), pdf);
  const items = (await get("lessons?date=2026-12-14", s)).items;
  assert.equal(items.find((x) => x.id === 1).files.length, 2);
  assert.ok(items.find((x) => x.id === 1).files.every((f) => !f.fileKey));
  await get("files", s, 403);
  assert.ok((await get("files", t)).some((f) => f.id === first.id));
  const other = "lessons/5/files/" + first.id; // Та же роль teacher ведёт занятие 5.
  await request("POST", other, 201, t);
  const usage = async () =>
    (await get("files", a)).find((f) => f.id === first.id);
  assert.equal((await usage()).lessonCount, 2);
  assert.ok(!("fileKey" in (await usage())));
  await request("POST", other, 409, t);
  await request("POST", "lessons/2/files/" + first.id, 403, t);
  assert.deepEqual(await get(other, s), pdf);
  await request("DELETE", "files/" + first.id, 409, a);
  await request("DELETE", route + "/" + first.id, 200, t);
  await get(route + "/" + first.id, s, 404);
  assert.deepEqual(await get(other, s), pdf);
  assert.equal((await usage()).lessonCount, 1);
  await request("DELETE", other, 200, t);
  assert.equal((await usage()).lessonCount, 0);
  const temp = await add({}, 201);
  await request("POST", "lessons/" + temp.id + "/files/" + second.id, 201, a);
  await request("DELETE", "lessons/" + temp.id, 200, a);
  assert.equal(
    (await get("files", a)).find((f) => f.id === second.id).lessonCount,
    1,
  );
  assert.ok((await get("files", t)).some((f) => f.id === first.id));
  await request("DELETE", "files/" + first.id, 403, t);
  await request("DELETE", "files/" + first.id, 200, a);
  assert.deepEqual(await get(route + "/" + second.id, s), pdf);
  await request("DELETE", route + "/" + second.id, 200, t);
  await request("DELETE", "files/" + second.id, 200, a);
  assert.deepEqual(fs.readdirSync(folder), []);
  console.log("OK", count);
}
run()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    agent?.destroy();
    await app?.close();
    await connection?.destroy();
    fs.rmSync(folder, { recursive: true, force: true });
  });
