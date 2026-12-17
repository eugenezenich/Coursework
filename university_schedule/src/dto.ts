import {
  IsEmail,
  IsInt,
  IsArray,
  ArrayNotEmpty,
  ArrayUnique,
  ArrayMaxSize,
  Min,
  Max,
  IsIn,
  Length,
  IsString,
  Matches,
  IsDateString,
  ValidateIf,
} from "class-validator";
import { Transform, Type } from "class-transformer";
import {
  ApiProperty as Field,
  ApiPropertyOptional as Opt,
} from "@nestjs/swagger";
const trim = () =>
  Transform(({ value }) => (typeof value === "string" ? value.trim() : value));
const optional = () => ValidateIf((_, v) => v !== undefined);
export class Login {
  @Field() @trim() @IsEmail() @Length(3, 120) email!: string;
  @Field() @IsString() @Length(8, 100) password!: string;
}
export class Item {
  @Field() @trim() @IsString() @Length(1, 100) name!: string;
  @Opt() @optional() @IsInt() @Min(1) @Max(10000) capacity?: number;
  @Opt() @optional() @IsInt() @Min(1) @Max(2147483647) programId?: number;
}
export class Register extends Login {
  @Field() @trim() @IsString() @Length(2, 100) name!: string;
  @Opt()
  @ValidateIf((o, v) => v !== undefined || o.groupIds === undefined)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  groupId?: number;
  @Opt({ type: [Number] })
  @optional()
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @ArrayMaxSize(100)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(2147483647, { each: true })
  groupIds?: number[];
}
export class Pair {
  @Field()
  @Matches(/^\d{4}-\d\d-\d\d$/)
  @IsDateString({ strict: true })
  date!: string;
  @Field() @Min(0) @Max(1439) @IsInt() startMinute!: number;
  @Field() @Min(1) @Max(1440) @IsInt() endMinute!: number;
  @Field() @IsIn(["Лекция", "Практика", "Лабораторная"]) kind!: string;
  @Field() @IsInt() @Min(1) @Max(2147483647) groupId!: number;
  @Field() @IsInt() @Min(1) @Max(2147483647) teacherId!: number;
  @Field() @IsInt() @Min(1) @Max(2147483647) roomId!: number;
  @Field() @IsInt() @Min(1) @Max(2147483647) subjectId!: number;
}
export class StudentGroups {
  @Field({ type: [Number] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique()
  @ArrayMaxSize(100)
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(2147483647, { each: true })
  groupIds!: number[];
}
export class Filters {
  @Opt() @optional() @IsIn(["true", "false"]) mine?: string;
  @Opt()
  @optional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  programId?: number;
  @Opt() @optional() @IsString() @Length(0, 100) q?: string;
  @Opt() @optional() @Type(() => Number) @IsInt() @Min(1) @Max(1000000) page =
    1;
  @Opt() @optional() @Type(() => Number) @IsInt() @Min(1) @Max(100) size = 8;
  @Opt()
  @optional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  groupId?: number;
  @Opt()
  @optional()
  @Matches(/^\d+(,\d+)*$/)
  @Length(1, 1100)
  groupIds?: string;
  @Opt()
  @optional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  teacherId?: number;
  @Opt()
  @optional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  roomId?: number;
  @Opt()
  @optional()
  @Matches(/^\d{4}-\d\d-\d\d$/)
  @IsDateString({ strict: true })
  date?: string;
}
