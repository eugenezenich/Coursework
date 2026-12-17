import {
  Entity,
  PrimaryGeneratedColumn,
  PrimaryColumn,
  CreateDateColumn,
  Column,
  JoinColumn,
  ManyToOne,
} from "typeorm";
export class Named {
  @PrimaryGeneratedColumn() id!: number;
  @Column() name!: string;
}
@Entity("users")
export class User extends Named {
  @Column({ type: "varchar", nullable: true, unique: true }) email!:
    string | null;
  @Column({ type: "varchar", nullable: true, select: false }) passwordHash!:
    string | null;
  @Column() role!: string;
}
@Entity("study_programs")
export class Program extends Named {}
@Entity("student_groups")
export class Group extends Named {
  @Column() programId!: number;
  @ManyToOne(() => Program)
  @JoinColumn({ name: "programId" })
  program!: Program;
}
@Entity("subjects")
export class Subject extends Named {}
@Entity("rooms")
export class Room extends Named {
  @Column() capacity!: number;
}
export const books = {
  groups: Group,
  teachers: User,
  rooms: Room,
  subjects: Subject,
  programs: Program,
};
@Entity("student_group_memberships")
export class Membership {
  @PrimaryColumn({ type: "int" }) studentId!: number;
  @PrimaryColumn({ type: "int" }) groupId!: number;
  @ManyToOne(() => User, {
    onDelete: "CASCADE",
  })
  @JoinColumn({ name: "studentId" })
  student!: User;
  @ManyToOne(() => Group) @JoinColumn({ name: "groupId" }) group!: Group;
}
@Entity("lessons")
export class Lesson {
  @PrimaryGeneratedColumn() id!: number;
  @Column({ type: "date" }) date!: string;
  @Column() startMinute!: number;
  @Column() endMinute!: number;
  @Column() kind!: string;
  @Column() groupId!: number;
  @Column() teacherId!: number;
  @Column() roomId!: number;
  @Column() subjectId!: number;
  @ManyToOne(() => Group) @JoinColumn({ name: "groupId" }) group!: Group;
  @ManyToOne(() => User)
  @JoinColumn({ name: "teacherId" })
  teacher!: User;
  @ManyToOne(() => Room) @JoinColumn({ name: "roomId" }) room!: Room;
  @ManyToOne(() => Subject)
  @JoinColumn({ name: "subjectId" })
  subject!: Subject;
  files!: StoredFile[];
}
@Entity("files")
export class StoredFile {
  @PrimaryGeneratedColumn() id!: number;
  @Column({ select: false, unique: true }) fileKey!: string;
  @Column() fileName!: string;
  @Column() fileType!: string;
  @Column({ type: "int", nullable: true }) sizeBytes!: number | null;
  @CreateDateColumn({ type: "timestamptz", nullable: true })
  uploadedAt!: Date | null;
}
@Entity("lesson_files")
export class LessonFile {
  @PrimaryColumn({ type: "int" }) lessonId!: number;
  @PrimaryColumn({ type: "int" }) fileId!: number;
  @ManyToOne(() => Lesson, { onDelete: "CASCADE" })
  @JoinColumn({ name: "lessonId" })
  lesson!: Lesson;
  @ManyToOne(() => StoredFile, { onDelete: "RESTRICT" })
  @JoinColumn({ name: "fileId" })
  file!: StoredFile;
}
