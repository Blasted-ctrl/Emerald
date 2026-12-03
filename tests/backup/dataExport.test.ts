/**
 * @jest-environment node
 */
import * as nfs from 'node:fs';
import * as npath from 'node:path';

import { strFromU8, unzipSync } from 'fflate';

import { buildDataExport, uniqueSlug } from '@/services/backup/dataExport';
import { writeDataExport } from '@/services/backup/engine';

import { createTestDb } from '../helpers/nodeDb';
import { NodeFileSystem, tempDir } from './nodePlatform';
import { seed, T0 } from './seed';

describe('data export', () => {
  it('produces CSV, JSON and Markdown for everything', async () => {
    const db = await createTestDb();
    await seed(db, 'file:///data/user/0/app.emerald/files/');
    const files = await buildDataExport(db, T0);
    const byName = new Map(files.map((f) => [f.name, f.text]));
    expect([...byName.keys()]).toEqual(
      expect.arrayContaining([
        'README.txt',
        'courses.csv',
        'assignments.csv',
        'exams.csv',
        'calendar_events.csv',
        'study_sessions.csv',
        'flashcards.csv',
        'flashcard_reviews.csv',
        'practice_exams.json',
        'tutor/2026-11-02-diagonalization.md',
        'study-guides/midterm-review.md',
      ]),
    );
    expect(byName.get('README.txt')).toMatch(/notebooks: open a notebook and use Export/);

    const courses = byName.get('courses.csv')!;
    expect(courses.startsWith('﻿Name,Code,Professor')).toBe(true);
    expect(courses).toContain('Linear Algebra A,MATH 221,"Dr. ""Q"", Smith"');

    const assignments = byName.get('assignments.csv')!;
    expect(assignments).toContain('"Problem set 3, part 2"');
    expect(assignments).toContain(`"'=SUM(A1:A3)\nshow work"`);
    expect(assignments).toContain(',high,');

    expect(byName.get('flashcards.csv')).toContain('"λ with Av = λv, ""nonzero"" v"');

    const exams = JSON.parse(byName.get('practice_exams.json')!);
    expect(exams[0].title).toBe('Quiz 1');
    expect(exams[0].questions[0].options).toEqual(['0', '1']);
    expect(exams[0].questions[0].answer).toEqual([1]);
    expect(exams[0].attempts[0].answers.map((a: { response: string }) => a.response)).toEqual(['[1]', '[handwritten answer]']);

    const chat = byName.get('tutor/2026-11-02-diagonalization.md')!;
    expect(chat).toMatch(/^# Diagonalization/);
    expect(chat).toContain('## You');
    expect(chat).toContain('## Tutor');
    expect(chat).toContain('A matrix is **diagonalizable** when…');

    expect(byName.get('study-guides/midterm-review.md')).toMatch(/^# Midterm review[\s\S]*Spectral theorem/);
  });

  it('writes a ZIP that standard tools can open', async () => {
    const db = await createTestDb();
    await seed(db, 'file:///x/');
    const dir = tempDir('export');
    const fs = new NodeFileSystem(npath.join(dir, 'files'), npath.join(dir, 'cache'));
    const dest = `${fs.cacheRoot}export.zip`;
    const result = await writeDataExport(fs, db, dest, undefined, T0);
    const zip = unzipSync(new Uint8Array(nfs.readFileSync(npath.join(dir, 'cache', 'export.zip'))));
    const names = Object.keys(zip);
    expect(names.length).toBe(result.files);
    expect(names.every((n) => n.startsWith('Emerald export 2026-11-02/'))).toBe(true);
    expect(strFromU8(zip['Emerald export 2026-11-02/README.txt']!)).toMatch(/^Emerald data export/);
    expect(fs.exists(`${dest}.partial`)).toBe(false);
    nfs.rmSync(dir, { recursive: true, force: true });
  });

  it('makes unique, file-safe slugs', () => {
    const used = new Set<string>();
    expect(uniqueSlug('Eigen / values: Ch. 5', used)).toBe('eigen-values-ch-5');
    expect(uniqueSlug('Eigen / values: Ch. 5', used)).toBe('eigen-values-ch-5-2');
    expect(uniqueSlug('Ünïcödé', used)).toBe('unicode');
    expect(uniqueSlug('???', used)).toBe('untitled');
  });
});
