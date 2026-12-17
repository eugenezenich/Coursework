import "reflect-metadata";
import "dotenv/config";
import { NestFactory } from "@nestjs/core";
import { Module, ValidationPipe, BadRequestException } from "@nestjs/common";
import { NestExpressApplication } from "@nestjs/platform-express";
import { SwaggerModule, DocumentBuilder } from "@nestjs/swagger";
import { JwtModule } from "@nestjs/jwt";
import { DataSource } from "typeorm";
import { randomBytes } from "node:crypto";
import { readFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { PGliteDriver, getPGliteInstance } from "typeorm-pglite";
import { books, Lesson, Membership, LessonFile, StoredFile } from "./entities";
import { Auth, Schedule, Errors, Access, folder } from "./api";
export async function createApplication() {
  const demo = process.argv.includes("--demo");
  const secret = demo
    ? randomBytes(32).toString("hex")
    : process.env.JWT_SECRET;
  if (!secret || secret.length < 32 || (!demo && !process.env.DATABASE_URL))
    throw Error(
      "Задайте DATABASE_URL и JWT_SECRET (от 32 символов) в .env или используйте npm run demo",
    );
  const { btree_gist } =
    await import("@electric-sql/pglite/contrib/btree_gist");
  const options = demo
    ? { driver: new PGliteDriver({ extensions: { btree_gist } }).driver }
    : { url: process.env.DATABASE_URL };
  if (demo) {
    const pg = await getPGliteInstance();
    await pg.exec(readFileSync("database/init.sql", "utf8"));
    console.log((await pg.query("select version()")).rows);
  }
  const db = await new DataSource({
    type: "postgres",
    ...options,
    entities: [
      ...Object.values(books),
      Lesson,
      Membership,
      LessonFile,
      StoredFile,
    ],
    synchronize: false,
    installExtensions: false,
  }).initialize();
  await db.getRepository(Lesson).count();
  mkdirSync(folder, { recursive: true });
  @Module({
    imports: [JwtModule.register({ secret, signOptions: { expiresIn: "8h" } })],
    providers: [{ provide: DataSource, useValue: db }, Access],
    controllers: [Auth, Schedule],
  })
  class App {}
  const app = await NestFactory.create<NestExpressApplication>(App, {
    logger: ["error", "warn"],
  });
  app.setGlobalPrefix("api");
  app.useStaticAssets(resolve("public"));
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: (errors) =>
        new BadRequestException(
          "Проверьте поля формы (" +
            errors.map((e) => e.property).join(", ") +
            ")",
        ),
    }),
  );
  app.useGlobalFilters(new Errors());
  const spec = new DocumentBuilder()
    .setTitle("Расписание вуза")
    .setVersion("1.0")
    .addBearerAuth()
    .build();
  SwaggerModule.setup("api/docs", app, SwaggerModule.createDocument(app, spec));
  await app.init();
  return { app, db };
}
async function main() {
  const { app } = await createApplication();
  await app.listen(Number(process.env.PORT || 3036), "127.0.0.1");
  console.log("Открыть " + (await app.getUrl()));
}
if (require.main === module)
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
