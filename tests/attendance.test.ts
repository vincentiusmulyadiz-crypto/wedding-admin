// Jalankan: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { withoutWish } from '../src/lib/format.ts';
import {
  classifyEventAttendance,
  DEFAULT_EVENT_SESSIONS,
  getInvitedEvents,
  withFormerNames,
  type EventSessionItem,
} from '../src/lib/eventSessions.ts';

const IDS = ['akad', 'reception', 'ev-3-1', 'ev-4-1'];
const rows = (...labels: string[]): EventSessionItem[] =>
  labels.map((label, i) => ({ id: IDS[i], label, code: ['a', 'r', '3', '4'][i] }));
const label = (sessions: EventSessionItem[], att: string, msg: string | null, invitedTo?: string) =>
  classifyEventAttendance(att, msg, sessions, invitedTo).label;

const SEKAR = rows('Resepsi', 'Ngunduh Mantu');
const DEFAULT = rows('Akad', 'Resepsi');
const THREE = rows('Akad Nikah', 'Resepsi', 'Ngunduh Mantu');

const cases: [string, EventSessionItem[], string, string | null, string | undefined, string][] = [
  ['laporan: undangan Resepsi saja', SEKAR, 'hadir', '[Hadir: Resepsi] Happy Wedding', 'akad', 'Resepsi Saja'],
  ['diundang semua, pilih Resepsi', SEKAR, 'hadir', '[Hadir: Resepsi] Happy Wedding', 'all', 'Resepsi Saja'],
  ['Ngunduh Mantu saja', SEKAR, 'hadir', '[Hadir: Ngunduh Mantu]', 'reception', 'Ngunduh Mantu Saja'],
  ['status tanpa catatan', SEKAR, 'hadir_pemberkatan', 'Selamat', 'all', 'Resepsi Saja'],
  ['semua acara', SEKAR, 'hadir_semua', '[Hadir: Attend All] Selamat', 'all', 'Resepsi & Ngunduh Mantu'],
  ['"semua" dari tamu satu acara', SEKAR, 'hadir_semua', null, 'akad', 'Resepsi Saja'],
  ['dua nama', SEKAR, 'hadir', '[Hadir: Resepsi, Ngunduh Mantu]', undefined, 'Resepsi & Ngunduh Mantu'],
  ['isi ucapan tidak dibaca', DEFAULT, 'hadir', '[Hadir: Akad] semoga hadir semua acara dan resepsi', undefined, 'Akad Saja'],
  ['isi ucapan tanpa catatan', DEFAULT, 'hadir', 'maaf hanya bisa ke resepsi', undefined, 'Hadir'],
  ['tidak hadir', DEFAULT, 'tidak_hadir', 'semoga semua acara lancar', 'akad', ''],
  ['bawaan: resepsi', DEFAULT, 'hadir_resepsi', null, undefined, 'Resepsi Saja'],
  ['bawaan: pemberkatan', DEFAULT, 'hadir', '[Hadir: Pemberkatan]', undefined, 'Akad Saja'],
  ['bawaan: reservation', DEFAULT, 'hadir', '[Hadir: Reservation]', undefined, 'Resepsi Saja'],
  ['bawaan: keduanya', DEFAULT, 'hadir_keduanya', null, undefined, 'Akad & Resepsi'],
  ['bahasa lain', rows('Holy Matrimony', 'Reception'), 'hadir', '[Hadir: Resepsi]', undefined, 'Reception Saja'],
  ['gabungan dengan &', DEFAULT, 'hadir', '[Hadir: Holy Matrimony & Reception]', undefined, 'Akad & Resepsi'],
  ['acara tak terdaftar', DEFAULT, 'hadir', '[Hadir: Adat]', undefined, 'Adat Saja'],
  ['urutan dibalik', rows('Resepsi', 'Akad'), 'hadir_pemberkatan', null, undefined, 'Akad Saja'],
  ['2 dari 3', THREE, 'hadir', '[Hadir: Resepsi, Ngunduh Mantu]', undefined, 'Resepsi & Ngunduh Mantu'],
  ['3 dari 3', THREE, 'hadir', '[Hadir: Akad Nikah, Resepsi, Ngunduh Mantu]', undefined, 'Semua Acara'],
  ['semua sesi', THREE, 'hadir', '[Hadir: Semua Sesi]', undefined, 'Semua Acara'],
  ['nama mirip: yang terdekat', rows('Resepsi Ngunduh Mantu', 'Resepsi'), 'hadir', '[Hadir: Resepsi]', undefined, 'Resepsi Saja'],
  ['dua resepsi: yang diundang', rows('Resepsi Jakarta', 'Resepsi Solo'), 'hadir', '[Hadir: Resepsi]', 'reception', 'Resepsi Solo Saja'],
  ['baris gabungan', rows('Akad & Resepsi', 'Ngunduh Mantu'), 'hadir', '[Hadir: Resepsi]', undefined, 'Akad & Resepsi Saja'],
  ['hanya satu acara', rows('Akad & Ramah Tamah').slice(0, 1), 'hadir', null, undefined, 'Akad & Ramah Tamah'],
];
for (const [name, sessions, att, msg, invited, want] of cases) {
  test(name, () => assert.equal(label(sessions, att, msg, invited), want));
}

test('acara gabungan ikut terhitung saat semua bagiannya dihadiri', () => {
  const s = rows('Akad', 'Resepsi', 'Ngunduh Mantu', 'Resepsi & Ngunduh Mantu');
  assert.equal(label(s, 'hadir', '[Hadir: Akad, Resepsi, Ngunduh Mantu]'), 'Semua Acara');
  assert.equal(label(s, 'hadir', '[Hadir: Resepsi, Ngunduh Mantu]'), 'Resepsi & Ngunduh Mantu');
});

test('nama acara diganti setelah konfirmasi masuk: konfirmasi ikut nama baru', () => {
  const rename = (from: EventSessionItem[], ...labels: string[]) =>
    withFormerNames(from, from.map((s, i) => ({ ...s, label: labels[i] })));
  const start = rename(DEFAULT_EVENT_SESSIONS, 'Resepsi', 'Ngunduh Mantu');
  const once = rename(start, 'Syukuran Keluarga', 'Pesta Solo');
  const twice = rename(once, 'Malam Bahagia', 'Jamuan Solo');
  for (const [s, first, second] of [
    [start, 'Resepsi', 'Ngunduh Mantu'],
    [once, 'Syukuran Keluarga', 'Pesta Solo'],
    [twice, 'Malam Bahagia', 'Jamuan Solo'],
  ] as const) {
    assert.equal(label(s, 'hadir', '[Hadir: Resepsi] Selamat'), `${first} Saja`);
    assert.equal(label(s, 'hadir', '[Hadir: Ngunduh Mantu] Selamat'), `${second} Saja`);
    assert.equal(label(s, 'hadir_semua', '[Hadir: Attend All]'), `${first} & ${second}`);
  }
  assert.deepEqual(rename(twice, 'Resepsi', 'Ngunduh Mantu').map((s) => s.label), ['Resepsi', 'Ngunduh Mantu']);
  // nama bawaan "Akad"/"Resepsi" yang langsung diganti tidak dicatat sebagai nama lama
  assert.ok(start.every((s) => !s.formerNames));
});

test('nama di dashboard berbeda sejak awal: tamu satu acara tetap benar lewat undangannya', () => {
  const s = rows('Malam Bahagia', 'Jamuan Solo');
  assert.equal(label(s, 'hadir', '[Hadir: Resepsi]', 'akad'), 'Malam Bahagia Saja');
  assert.equal(label(s, 'hadir', '[Hadir: Resepsi]', 'reception'), 'Jamuan Solo Saja');
});

test('acara undangan ditemukan dari kode, nama, dan grup', () => {
  const meta = { Ab1c: { event_filter: 'akad' }, budi: { event_filter: 'reception' }, 'grup kantor': { event_filter: 'akad' } };
  assert.equal(getInvitedEvents(meta, 'Ab1c'), 'akad');
  assert.equal(getInvitedEvents(meta, 'Budi'), 'reception');
  assert.equal(getInvitedEvents(meta, 'GROUP:Grup Kantor'), 'akad');
  assert.equal(getInvitedEvents(meta, null), undefined);
});

test('hapus ucapan tidak mengubah acara yang dihadiri', () => {
  for (const [, s, att, msg] of cases) {
    for (const o of withoutWish(att as never, msg, s)) assert.equal(label(s, o.attendance, o.message), label(s, att, msg));
  }
});
