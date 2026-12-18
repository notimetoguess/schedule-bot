import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { resultPages, renderResultPage, profileText } from "../src/student/presentation.js";

test("mobile pages wrap long titles without losing assessments, zero or ungraded results", async () => {
  const rows = Array.from({ length: 14 }, (_, index) => ({
    semesterId: 7, semesterName: "07 семестр", disciplineName: "Основи моделювання ".repeat(6) + index,
    score: index === 0 ? "0" : undefined, type: "Екзамен", instructor: "Викладач", credits: "5", ects: index === 0 ? "F" : undefined,
  }));
  const pages = resultPages(rows);
  assert(pages.length > 1);
  assert.equal(pages.flatMap(page => page.cards).length, rows.length);
  assert.match(pages[0]!.text, /0\/100 \(ECTS F\)/);
  assert.match(pages[0]!.text, /Не оцінено/);
  assert.match(
    resultPages([{ semesterId: 1, semesterName: "01 семестр", disciplineName: "Тест", score: "86", ects: "B" }])[0]!.text,
    /86\/100 \(ECTS B\)/,
  );
  assert.match(
    resultPages([{ semesterId: 1, semesterName: "01 семестр", disciplineName: "Тест", score: "88" }])[0]!.text,
    /88\/100/,
  );
  for (const page of pages) assert(page.text.length <= 4096);
  const metadata = await sharp(await renderResultPage(pages[0]!)).metadata();
  assert.equal(metadata.format, "jpeg");
  assert.equal(metadata.width, 1200);
  assert(metadata.height! <= 2400);
});

test("profile is plain text with no undefined fields and has an empty state", () => {
  assert.match(profileText({}), /немає/i);
  assert.equal(profileText({ course: "2 курс" }), "Профіль\n\nКурс: 2 курс");
  assert.deepEqual(resultPages([]), []);
});
