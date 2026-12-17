import {
  Controller,
  Post,
  Delete,
  Put,
  Get,
  Body,
  Param,
  ParseIntPipe,
  Query,
  Req,
  Res,
  UnauthorizedException,
  ForbiddenException,
  NotFoundException,
  BadRequestException,
  ConflictException,
  UseGuards,
  Injectable,
  ExecutionContext,
  UseInterceptors,
  UploadedFile,
  Catch,
  ArgumentsHost,
  HttpException,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import {
  ApiTags,
  ApiBearerAuth,
  ApiConsumes,
  ApiBody,
  ApiOperation,
} from "@nestjs/swagger";
import { Request, Response } from "express";
import { JwtService } from "@nestjs/jwt";
import { DataSource, QueryFailedError, In } from "typeorm";
import { randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { writeFile, rm } from "node:fs/promises";
import { resolve, join } from "node:path";
import {
  User,
  Lesson,
  books,
  Named,
  Group,
  Membership,
  LessonFile,
  StoredFile,
} from "./entities";
import { Register, Login, Item, Pair, Filters, StudentGroups } from "./dto";
export const folder = resolve(process.env.UPLOAD_DIR || "uploads");
type Session = Request & { user: User };
const derive = promisify(scrypt);
@Catch()
export class Errors {
  catch(e: unknown, ctx: ArgumentsHost) {
    const res = ctx.switchToHttp().getResponse<Response>();
    let status = 500,
      message = "Ошибка сервера. Повторите попытку.";
    if (e instanceof HttpException) {
      status = e.getStatus();
      message = status === 413 ? "Файл больше 5 МБ" : e.message;
    } else if (e instanceof QueryFailedError) {
      const { code, constraint } = e.driverError as {
        code: string;
        constraint: string;
      };
      const reasons: Record<string, string> = {
        no_room_overlap: "Аудитория занята",
        no_teacher_overlap: "У преподавателя уже есть пара",
        no_group_overlap: "У группы уже есть пара",
      };
      if (code === "23P01") {
        status = 409;
        message = (reasons[constraint] || "Накладка") + " в это время.";
      }
      if (code === "23505") {
        status = 409;
        message = "Такая запись уже существует.";
      }
      if (code === "23503") {
        status = 409;
        message = "Связанная запись отсутствует или используется.";
      }
      if (["23514", "22008", "22003", "22007"].includes(code)) {
        status = 400;
        message = "Проверьте дату, время и значения полей.";
      }
    }
    if (status === 500)
      console.error(e instanceof Error ? e.message : "Ошибка");
    res.status(status).json({ message });
  }
}
@Injectable()
export class Access {
  constructor(
    private db: DataSource,
    private jwt: JwtService,
  ) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<Session>();
    let id: number;
    try {
      id = this.jwt.verify(
        req.headers.authorization?.match(/^Bearer (.+)$/)?.[1] || "",
      ).sub;
    } catch {
      throw new UnauthorizedException("Войдите в систему заново.");
    }
    const u = await this.db.getRepository(User).findOneBy({ id });
    if (!u) throw new UnauthorizedException("Пользователь не найден.");
    req.user = u;
    return true;
  }
}
@ApiTags("Вход и регистрация")
@Controller("auth")
export class Auth {
  constructor(
    private db: DataSource,
    private jwt: JwtService,
  ) {}
  @Get("mode") mode() {
    return { demo: process.argv.includes("--demo") };
  }
  @Get("groups") groups() {
    return this.db
      .getRepository(Group)
      .find({ relations: { program: true }, order: { name: "ASC" } });
  }
  private async result(u: User) {
    const { id, name, email, role } = u;
    const teacherId = role === "teacher" ? id : null;
    const studentId = role === "student" ? id : null;
    const memberships = studentId
      ? await this.db.getRepository(Membership).find({
          where: { studentId },
          relations: { group: true },
        })
      : [];
    const groupIds = memberships.map((m) => m.groupId).sort((a, b) => a - b);
    const programIds = [
      ...new Set(memberships.map((m) => m.group.programId)),
    ].sort((a, b) => a - b);
    return {
      token: this.jwt.sign({ sub: id }),
      user: {
        id,
        name,
        email,
        role,
        teacherId,
        studentId,
        groupId: groupIds[0] ?? null,
        groupIds,
        programIds,
      },
    };
  }
  @Post("register")
  @ApiOperation({ summary: "Регистрация студента" })
  async register(@Body() input: Register) {
    if (input.groupIds && input.groupId !== undefined)
      throw new BadRequestException("Передайте groupIds или groupId.");
    const groupIds = input.groupIds ?? (input.groupId ? [input.groupId] : []);
    if (!groupIds.length) throw new BadRequestException("Выберите группы.");
    const salt = randomBytes(16).toString("hex");
    const key = (await derive(input.password, salt, 64)) as Buffer;
    const user = await this.db.transaction(async (manager) => {
      const repo = manager.getRepository(User);
      const user = await repo.save(
        repo.create({
          name: input.name,
          role: "student",
          email: input.email.toLowerCase(),
          passwordHash: salt + ":" + key.toString("hex"),
        }),
      );
      const memberships = manager.getRepository(Membership);
      await memberships.save(
        groupIds.map((groupId) =>
          memberships.create({ studentId: user.id, groupId }),
        ),
      );
      return user;
    });
    return this.result(user);
  }
  @Post("login") async login(@Body() input: Login) {
    const user = await this.db
      .getRepository(User)
      .createQueryBuilder("u")
      .addSelect("u.passwordHash")
      .where("u.email = :email", { email: input.email.toLowerCase() })
      .getOne();
    const [salt, hash] = (user?.passwordHash || "dummy:").split(":");
    const key = (await derive(input.password, salt, 64)) as Buffer;
    if (
      !user ||
      !user.passwordHash ||
      hash.length !== 128 ||
      !timingSafeEqual(key, Buffer.from(hash, "hex"))
    )
      throw new UnauthorizedException("Неверная почта или пароль.");
    return this.result(user);
  }
}
function dispatch(req: Session) {
  if (req.user.role !== "dispatcher")
    throw new ForbiddenException("Изменять расписание может только диспетчер.");
}
function checkTime(p: Pair) {
  if (p.startMinute >= p.endMinute)
    throw new BadRequestException("Конец пары должен быть позже начала.");
}
@ApiTags("Расписание и справочники")
@ApiBearerAuth()
@UseGuards(Access)
@Controller()
export class Schedule {
  constructor(private db: DataSource) {}
  private catalog(name: string) {
    if (!Object.hasOwn(books, name))
      throw new NotFoundException("Нет такого справочника.");
    return this.db.getRepository<
      Named & { capacity?: number; programId?: number; role?: string }
    >(books[name as keyof typeof books]);
  }
  private values(name: string, b: Item) {
    if (name === "teachers") return { name: b.name, role: "teacher" };
    if (name === "rooms" && !b.capacity)
      throw new BadRequestException("Укажите вместимость.");
    if (name === "groups") {
      if (!b.programId)
        throw new BadRequestException("Выберите направление подготовки.");
      return { name: b.name, programId: b.programId };
    }
    return name === "rooms"
      ? { name: b.name, capacity: b.capacity }
      : { name: b.name };
  }
  private catalogWhere(book: string, id: number) {
    return book === "teachers" ? { id, role: "teacher" } : { id };
  }
  @Get("catalog") async all() {
    const result: Record<string, Named[]> = {};
    for (const key of Object.keys(books))
      result[key] =
        key === "groups"
          ? await this.db
              .getRepository(Group)
              .find({ relations: { program: true }, order: { name: "ASC" } })
          : key === "teachers"
            ? await this.db.getRepository(User).find({
                where: { role: "teacher" },
                select: { id: true, name: true },
                order: { name: "ASC" },
              })
            : await this.catalog(key).find({ order: { name: "ASC" } });
    return result;
  }
  @Post("catalog/:book")
  @ApiOperation({
    summary: "Добавить запись (groups, rooms, teachers, subjects, programs)",
  })
  async add(@Req() r: Session, @Param("book") book: string, @Body() b: Item) {
    dispatch(r);
    const repo = this.catalog(book);
    const item = repo.create(this.values(book, b));
    await repo.insert(item);
    return item;
  }
  @Put("catalog/:book/:id") async change(
    @Req() r: Session,
    @Param("book") book: string,
    @Param("id", ParseIntPipe) id: number,
    @Body() b: Item,
  ) {
    dispatch(r);
    const repo = this.catalog(book);
    if (!(await repo.existsBy(this.catalogWhere(book, id))))
      throw new NotFoundException("Запись не найдена.");
    const where = this.catalogWhere(book, id);
    await repo.update(where, this.values(book, b));
    if (book === "teachers") return { id, name: b.name };
    return repo.findOneBy(where);
  }
  @Delete("catalog/:book/:id") async remove(
    @Req() r: Session,
    @Param("book") book: string,
    @Param("id", ParseIntPipe) id: number,
  ) {
    dispatch(r);
    const repo = this.catalog(book);
    if (!(await repo.existsBy(this.catalogWhere(book, id))))
      throw new NotFoundException("Запись не найдена.");
    if (book === "teachers") {
      const teacher = await this.db
        .getRepository(User)
        .findOneBy({ id, role: "teacher" });
      if (teacher?.email)
        throw new ConflictException(
          "Нельзя удалить преподавателя с учётной записью из справочника.",
        );
    }
    await repo.delete(this.catalogWhere(book, id));
    return { id };
  }
  @Get("students")
  @ApiOperation({ summary: "Студенты и их группы для диспетчера" })
  async students(@Req() r: Session) {
    dispatch(r);
    const students = await this.db.getRepository(User).find({
      where: { role: "student" },
      select: { id: true, name: true, email: true },
      order: { name: "ASC", id: "ASC" },
    });
    const memberships = await this.db
      .getRepository(Membership)
      .find({ order: { groupId: "ASC" } });
    const groups = new Map<number, number[]>();
    for (const { studentId, groupId } of memberships) {
      if (!groups.has(studentId)) groups.set(studentId, []);
      groups.get(studentId)!.push(groupId);
    }
    return students.map((student) => ({
      ...student,
      groupIds: groups.get(student.id) ?? [],
    }));
  }

  @Put("students/:id/groups")
  @ApiOperation({ summary: "Изменить группы студента одной транзакцией" })
  async assignGroups(
    @Req() r: Session,
    @Param("id", ParseIntPipe) studentId: number,
    @Body() input: StudentGroups,
  ) {
    dispatch(r);
    return this.db.transaction(async (manager) => {
      const student = await manager.getRepository(User).findOne({
        where: { id: studentId, role: "student" },
        lock: { mode: "pessimistic_write" },
      });
      if (!student) throw new NotFoundException("Студент не найден.");
      const links = manager.getRepository(Membership);
      await links.delete({ studentId });
      await links.insert(
        input.groupIds.map((groupId) => ({ studentId, groupId })),
      );
      return { studentId, groupIds: input.groupIds };
    });
  }
  private get lessons() {
    return this.db.getRepository(Lesson);
  }
  @Get("lessons")
  @ApiOperation({
    summary: "Поиск по дисциплине, группе, аудитории и преподавателю",
  })
  async list(@Query() f: Filters, @Req() r: Session) {
    const q = this.lessons
      .createQueryBuilder("l")
      .innerJoinAndSelect("l.group", "g")
      .innerJoinAndSelect("g.program", "program")
      .innerJoin("l.teacher", "t")
      .addSelect(["t.id", "t.name"])
      .innerJoinAndSelect("l.room", "r")
      .innerJoinAndSelect("l.subject", "s");
    for (const key of ["groupId", "teacherId", "roomId", "date"] as const)
      if (f[key]) q.andWhere("l." + key + " = :" + key, { [key]: f[key] });
    if (f.programId)
      q.andWhere("g.programId = :programId", { programId: f.programId });
    if (f.mine === "true") {
      if (r.user.role === "student")
        q.innerJoin(
          Membership,
          "m",
          "m.groupId = g.id AND m.studentId = :userId",
          { userId: r.user.id },
        );
      else if (r.user.role === "teacher")
        q.andWhere("l.teacherId = :userId", { userId: r.user.id });
      else
        throw new BadRequestException("У диспетчера нет личного расписания.");
    }
    if (f.groupIds) {
      const ids = f.groupIds.split(",").map(Number);
      if (
        ids.length > 100 ||
        ids.some((id) => !Number.isInteger(id) || id < 1 || id > 2147483647)
      )
        throw new BadRequestException("Некорректный список групп.");
      q.andWhere("l.groupId IN (:...ids)", { ids });
    }
    if (f.q?.trim())
      q.andWhere(
        "concat_ws(' ',g.name,program.name,t.name,r.name,s.name,l.kind) ILIKE :term",
        { term: "%" + f.q.trim() + "%" },
      );
    const total = await q.getCount();
    const items = await q
      .orderBy("l.date")
      .addOrderBy("l.startMinute")
      .addOrderBy("l.id")
      .limit(f.size)
      .offset((f.page - 1) * f.size)
      .getMany();
    const files = items.length
      ? await this.db.getRepository(LessonFile).find({
          where: { lessonId: In(items.map((lesson) => lesson.id)) },
          relations: { file: true },
          order: { fileId: "ASC" },
        })
      : [];
    for (const lesson of items)
      lesson.files = files
        .filter((link) => link.lessonId === lesson.id)
        .map((link) => link.file);
    return { items, total };
  }
  private async one(id: number) {
    const l = await this.lessons
      .createQueryBuilder("l")
      .where("l.id = :id", { id })
      .getOne();
    if (!l) throw new NotFoundException("Пара не найдена.");
    return l;
  }
  @Post("lessons") async create(@Req() r: Session, @Body() p: Pair) {
    dispatch(r);
    checkTime(p);
    const l = this.lessons.create(p);
    await this.lessons.insert(l);
    return l;
  }
  @Put("lessons/:id") async edit(
    @Req() r: Session,
    @Param("id", ParseIntPipe) id: number,
    @Body() p: Pair,
  ) {
    dispatch(r);
    checkTime(p);
    await this.one(id);
    await this.lessons.update(id, { ...p });
    return { id, ...p };
  }
  @Delete("lessons/:id") async drop(
    @Req() r: Session,
    @Param("id", ParseIntPipe) id: number,
  ) {
    dispatch(r);
    await this.one(id);
    await this.lessons.delete(id);
    return { id };
  }
  private async writable(r: Session, id: number) {
    const l = await this.one(id);
    if (
      r.user.role !== "dispatcher" &&
      !(r.user.role === "teacher" && r.user.id === l.teacherId)
    )
      throw new ForbiddenException(
        "Материал доступен для изменения только преподавателю пары или диспетчеру.",
      );
    return l;
  }
  @Post("lessons/:id/files")
  @ApiConsumes("multipart/form-data")
  @ApiBody({
    schema: {
      type: "object",
      properties: { file: { type: "string", format: "binary" } },
    },
  })
  @UseInterceptors(
    FileInterceptor("file", { limits: { fileSize: 5242880, files: 1 } }),
  )
  async upload(
    @Req() r: Session,
    @Param("id", ParseIntPipe) id: number,
    @UploadedFile() file: Express.Multer.File,
  ) {
    await this.writable(r, id);
    if (
      !file ||
      file.mimetype !== "application/pdf" ||
      !/\.pdf$/i.test(file.originalname) ||
      file.buffer.subarray(0, 5).toString() !== "%PDF-" ||
      !file.buffer.subarray(-1024).includes("%%EOF")
    )
      throw new BadRequestException("Допускается PDF до 5 МБ.");
    const fileKey = randomUUID(),
      fileName = Buffer.from(file.originalname, "latin1")
        .toString("utf8")
        .replace(/[/\\\r\n]/g, "_")
        .slice(-180);
    await writeFile(join(folder, fileKey), file.buffer);
    try {
      const saved = await this.db.transaction(async (manager) => {
        const repo = manager.getRepository(StoredFile);
        const stored = await repo.save(
          repo.create({
            fileKey,
            fileName,
            fileType: "application/pdf",
            sizeBytes: file.size,
          }),
        );
        await manager
          .getRepository(LessonFile)
          .insert({ lessonId: id, fileId: stored.id });
        return stored;
      });
      const { id: fileId, uploadedAt, sizeBytes, fileType } = saved;
      return {
        id: fileId,
        lessonId: id,
        fileName,
        fileType,
        sizeBytes,
        uploadedAt,
      };
    } catch (e) {
      await rm(join(folder, fileKey), { force: true });
      throw e;
    }
  }
  @Get("files")
  @ApiOperation({ summary: "Список материалов для повторного прикрепления" })
  async fileLibrary(@Req() r: Session) {
    if (r.user.role === "student")
      throw new ForbiddenException(
        "Список материалов доступен преподавателям и диспетчерам.",
      );
    return this.db
      .getRepository(StoredFile)
      .createQueryBuilder("f")
      .leftJoin(LessonFile, "link", "link.fileId = f.id")
      .select([
        "f.id AS id",
        'f.fileName AS "fileName"',
        'f.fileType AS "fileType"',
        'f.sizeBytes AS "sizeBytes"',
        'f.uploadedAt AS "uploadedAt"',
        'COUNT(link.lessonId)::int AS "lessonCount"',
      ])
      .groupBy("f.id")
      .orderBy("f.fileName")
      .addOrderBy("f.id")
      .getRawMany();
  }
  @Post("lessons/:id/files/:fileId")
  @ApiOperation({ summary: "Прикрепить ранее загруженный файл" })
  async attach(
    @Req() r: Session,
    @Param("id", ParseIntPipe) id: number,
    @Param("fileId", ParseIntPipe) fileId: number,
  ) {
    await this.writable(r, id);
    if (!(await this.db.getRepository(StoredFile).existsBy({ id: fileId })))
      throw new NotFoundException("Файл отсутствует.");
    await this.db.getRepository(LessonFile).insert({ lessonId: id, fileId });
    return { lessonId: id, fileId };
  }
  private async attachment(lessonId: number, fileId: number) {
    const file = await this.db
      .getRepository(StoredFile)
      .createQueryBuilder("f")
      .addSelect("f.fileKey")
      .innerJoin(LessonFile, "link", "link.fileId = f.id")
      .where("link.lessonId = :lessonId AND f.id = :fileId", {
        lessonId,
        fileId,
      })
      .getOne();
    if (!file) throw new NotFoundException("Файл отсутствует.");
    return file;
  }
  @Delete("lessons/:id/files/:fileId")
  @ApiOperation({ summary: "Убрать связь файла с занятием" })
  async unlink(
    @Req() r: Session,
    @Param("id", ParseIntPipe) id: number,
    @Param("fileId", ParseIntPipe) fileId: number,
  ) {
    await this.writable(r, id);
    const links = this.db.getRepository(LessonFile);
    const where = { lessonId: id, fileId };
    if (!(await links.existsBy(where)))
      throw new NotFoundException("Файл не прикреплён к занятию.");
    await links.delete(where);
    return { id: fileId };
  }
  @Delete("files/:fileId")
  @ApiOperation({
    summary: "Удалить файл, который больше не прикреплён к занятиям",
  })
  async deleteFile(
    @Req() r: Session,
    @Param("fileId", ParseIntPipe) fileId: number,
  ) {
    dispatch(r);
    const repo = this.db.getRepository(StoredFile);
    const file = await repo
      .createQueryBuilder("f")
      .addSelect("f.fileKey")
      .where("f.id = :fileId", { fileId })
      .getOne();
    if (!file) throw new NotFoundException("Файл отсутствует.");
    // Ограничение RESTRICT запрещает удаление файла, который используется в занятиях.
    await repo.delete(fileId);
    await rm(join(folder, file.fileKey), { force: true });
    return { id: fileId };
  }
  @Get("lessons/:id/files/:fileId") async download(
    @Param("id", ParseIntPipe) id: number,
    @Param("fileId", ParseIntPipe) fileId: number,
    @Res() res: Response,
  ) {
    const file = await this.attachment(id, fileId);
    res.type(file.fileType);
    res.download(join(folder, file.fileKey), file.fileName, (e) => {
      if (e && !res.headersSent)
        res.status(404).json({ message: "Файл отсутствует." });
    });
  }
}
