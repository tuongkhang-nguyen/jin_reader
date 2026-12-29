import { expect, it } from 'vitest'
import type { Cast } from '../../src/lib/reader/people'
import { isReading, isRomaji, makePronouncer, romajiToViet } from '../../src/lib/reader/pronounce'

it.each(Object.entries({
  Kazuma: 'Ca-du-ma', Satou: 'Xa-tô', Satō: 'Xa-tô', Satoh: 'Xa-tô', Sakura: 'Xa-cu-ra', Megumi: 'Mê-gu-mi', Yuki: 'Iu-ki', Hokkaido: 'Hốc-cai-đô',
  Shinichi: 'Si-ni-chi', "Ken'ichi": 'Kên-i-chi', Ichigo: 'I-chi-gô', Kurosawa: 'Cu-rô-xa-oa', Ryouta: 'Ri-ô-ta', Gojo: 'Gô-giô', Kei: 'Cây',
  Natsuki: 'Na-xư-ki', Kyouko: 'Ki-ô-cô', Miyamoto: 'Mi-a-mô-tô', Kawai: 'Ca-oai', Junpei: 'Gium-pây', Issei: 'Ít-xây', Hinata: 'Hi-na-ta',
  Naoto: 'Nao-tô', Tokyo: 'Tô-ki-ô', Fujiwara: 'Phu-gi-oa-ra', Mikoto: 'Mi-cô-tô', Shouko: 'Sô-cô', Kaguya: 'Ca-gu-i-a', Genji: 'Ghên-gi',
}))('đọc tên Nhật %s thành %s', (name, reading) => {
  expect(romajiToViet(name)).toBe(reading)
  expect(isRomaji(name)).toBe(true)
  expect(isReading(reading)).toBe(true)
})

it('không đụng tới tên Việt không dấu, tên Anh và chữ thường', () => {
  for (const word of ['Hoa', 'Nam', 'Mai', 'An', 'Sen', 'Hai', 'Khoa', 'Tuan', 'Minh', 'Rose', 'Kate', 'Alice', 'Smith', 'kazuma', 'Trần', 'Nguyễn', 'NATO', 'Quang', 'Huy', 'Thanh']) {
    expect(isRomaji(word), word).toBe(false)
  }
})

const cast = (people: string[], names: string[] = []): Cast => ({
  names: new Set(names), alias: new Map(), people: new Map(people.map((name) => [name, { gender: '', age: '', lines: 1 }])),
})

it('truyện Nhật: đổi tên trong câu, kính ngữ, nhân vật phụ; chữ Việt giữ nguyên', () => {
  const say = makePronouncer(cast(['Satou Kazuma', 'Megumi', 'Aqua'], ['Shibuya']))
  expect(say('“Kazuma-san, chờ đã!” Megumi gọi.')).toBe('“Ca-du-ma xan, chờ đã!” Mê-gu-mi gọi.')
  expect(say('Hoa anh đào ở Akihabara rơi, senpai ạ.')).toBe('Hoa anh đào ở A-ki-ha-ba-ra rơi, xem-pai ạ.')
  expect(say('Hai người đi chan canh.')).toBe('Hai người đi chan canh.')
})

it('chữ in hoa: tên lạ đọc liền thành tiếng, chữ viết tắt vẫn đánh vần', () => {
  const plain = makePronouncer(undefined)
  expect(plain('Tập đoàn KONAMO và SONY, TOYOTA, GOOGLE, SAMSUNG.')).toBe('Tập đoàn Konamo và Sony, Toyota, Google, Samsung.')
  for (const text of ['Gọi FBI, UBND, HTML, BIDV, HĐQT, THPT, TPHCM.', 'Chương XII, vua Louis XIV.', 'Thi IELTS ở USA.', 'Chuyến MH370, xe T800.', 'Lên TV đi, OK?']) {
    expect(plain(text)).toBe(text)
  }
  const say = makePronouncer(cast(['Satou Kazuma', 'Megumi', 'Ken'], ['Shibuya']))
  expect(say('KONAMO ở TOKYO. “KAZUMA-SAN! KEN ĐÂU?”')).toBe('Cô-na-mô ở Tô-ki-ô. “Ca-du-ma xan! Ken ĐÂU?”')
})

it('theo cách đọc tự gõ, kể cả khi tên có hai chữ', () => {
  const say = makePronouncer(cast(['Satou Kazuma', 'Megumi', 'Yukawa', 'Alice']), { Megumi: 'Mê-gu-mi', 'Kate Rose': 'Cây Rô xi' }, { Alice: 'A-lít' })
  expect(say('Yukawa-san, Alice và MEGUMI tới TOKYO gặp Kate Rose.')).toContain('Mê-gu-mi tới')
  expect(say('Kate Rose tới.')).toBe('Cây Rô xi tới.')
  expect(say('Yukawa và Alice tới Tokyo.')).toBe('Iu-ca-oa và A-lít tới Tô-ki-ô.')
})

it('truyện Trung, Việt: không đổi gì', () => {
  const text = 'Trần Bình An nhìn Hoa, Maria cười: “Tokyo xa lắm.”'
  expect(makePronouncer(cast(['Trần Bình An', 'Tô Uyển Nhi', 'Lý Tam']))(text)).toBe(text)
  expect(makePronouncer(undefined)(text)).toBe(text)
})

it('cách đọc tự gõ được ưu tiên nhất, rồi tới quy tắc tiếng Nhật, rồi tới AI', () => {
  const people = cast(['Satou Kazuma', 'Megumi', 'Yuki', 'Alice', 'Kate Rose'])
  const say = makePronouncer(people, { 'Satou Kazuma': 'Xa-tô Ca-giư-ma', 'Kate Rose': 'Cây Rô xi' }, { Megumi: 'Sai-bét', Alice: 'A-lít' })
  expect(say('Kazuma, Megumi, Alice và Kate Rose.')).toBe('Ca-giư-ma, Mê-gu-mi, A-lít và Cây Rô xi.')
  for (const bad of ['', 'a1', 'x<y', '--', 'a  b', 'a'.repeat(90), 5]) expect(isReading(bad)).toBe(false)
})
