import sharp from "sharp";
import { svgText, textWidth } from "../schedule/schedule-image-renderer.js";
import type { Assessment, ProfileSummary } from "../types.js";

export function profileText(profile: ProfileSummary): string {
  const fields = [
    ["ПІБ", profile.name], ["Група", profile.group], ["Курс", profile.course],
    ["Факультет", profile.faculty], ["Спеціальність", profile.specialty],
    ["Освітній рівень", profile.educationLevel], ["Університетська пошта", profile.email],
  ];
  const lines = fields.filter(([, value]) => value).map(([label, value]) => label + ": " + value);
  return lines.length ? "Профіль\n\n" + lines.join("\n") : "Даних профілю немає.";
}

function wrap(value: string, size: number, bold: boolean, maxWidth = 1040): string[] {
  const lines: string[] = [];
  let line = "";
  let width = 0;
  for (const char of value) {
    const advance = textWidth(char, size, bold);
    if (width + advance > maxWidth) {
      const split = line.lastIndexOf(" ") + 1 || line.length;
      lines.push(line.slice(0, split).trim());
      line = line.slice(split);
      width = textWidth(line, size, bold);
    }
    line += char;
    width += advance;
  }
  if (line.trim()) lines.push(line.trim());
  return lines;
}

function formatGrade(row: Assessment): string {
  const score = row.score ? (/^\d+(?:[.,]\d+)?$/.test(row.score) ? `${row.score}/100` : row.score) : undefined;
  if (score && row.ects) return `${score} (ECTS ${row.ects})`;
  if (score) return score;
  if (row.ects) return `ECTS ${row.ects}`;
  return "Не оцінено";
}

function resultCard(row: Assessment) {
  const graded = Boolean(row.score || row.ects);
  const grade = formatGrade(row);
  const details = [row.type, row.credits && "Кредити: " + row.credits].filter(Boolean).join(" · ");
  const teacher = row.instructor ? "Викладач: " + row.instructor : "Викладача не призначено";
  const title = wrap(row.disciplineName, 36, true);
  const score = wrap(grade, 36, true);
  const info = [...wrap(details, 31, false), ...wrap(teacher, 31, false)];
  const height = 60 + (title.length + score.length) * 50 + info.length * 43;
  return { title, score, graded, info, height, text: [row.disciplineName, grade, details, teacher].filter(Boolean).join("\n") };
}

type Card = ReturnType<typeof resultCard>;
export interface ResultPage { title: string; text: string; cards: Card[] }

export function resultPages(rows: Assessment[]): ResultPage[] {
  if (!rows.length) return [];
  const headerBudget = ("Успішність · " + rows[0]!.semesterName + " · 999/999\n\n").length;
  const textLimit = Math.max(512, 4096 - headerBudget);
  const groups: Card[][] = [];
  let height = 0;
  let length = 0;
  for (const row of rows) {
    const card = resultCard(row);
    if (!groups.length || height + card.height > 2350 || length + card.text.length > textLimit) {
      groups.push([]);
      height = 135;
      length = 0;
    }
    groups.at(-1)!.push(card);
    height += card.height + 20;
    length += card.text.length + 2;
  }
  return groups.map((cards, index) => {
    const title = "Успішність · " + rows[0]!.semesterName + " · " + (index + 1) + "/" + groups.length;
    return { title, text: [title, ...cards.map(card => card.text)].join("\n\n"), cards };
  });
}

export async function renderResultPage(page: ResultPage): Promise<Buffer> {
  const titleLines = wrap(page.title, 43, true, 1104);
  const parts: string[] = [];
  let top = 79;
  for (const line of titleLines) {
    parts.push(svgText(line, 48, top, 43, true, "#f1f5ff"));
    top += 54;
  }
  top = Math.max(120, top - 13);
  for (const card of page.cards) {
    parts.push(`<rect x="36" y="${top}" width="1128" height="${card.height}" rx="24" fill="#192645" stroke="#51658b"/>`);
    let baseline = top + 60;
    for (const line of card.title) {
      parts.push(svgText(line, 76, baseline, 36, true, "#f1f5ff"));
      baseline += 50;
    }
    for (const line of card.score) {
      parts.push(svgText(line, 76, baseline, 36, true, card.graded ? "#7ee2a8" : "#94a8cf"));
      baseline += 50;
    }
    for (const line of card.info) {
      parts.push(svgText(line, 76, baseline, 31, false, "#c2cfea"));
      baseline += 43;
    }
    top += card.height + 20;
  }
  if (top > 2400) throw new Error("Result card exceeds page height");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="${top}"><rect width="100%" height="100%" fill="#101a33"/>${parts.join("")}</svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 90 }).toBuffer();
}
