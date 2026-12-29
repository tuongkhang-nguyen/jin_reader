import { describe, expect, it } from 'vitest'
import { countChars } from '../../src/lib/epub/text'
import { planVoice, voiceGender } from '../../src/lib/reader/voice-plan'
import { chapterSentences } from '../../src/lib/reader/speaker'
import { castDialogue, quickCast, splitDialogue } from '../../src/lib/reader/dialogue'

const said = (text: string) => splitDialogue(text).filter((p) => p.said).map((p) => p.text.trim())
/** Kết quả dạng "Người nói: lời thoại", bỏ lời kể. */
const script = (...paragraphs: string[]) => {
  const cast = quickCast([paragraphs])
  return castDialogue(paragraphs, cast).flat().filter((s) => s.speaker).map((s) => `${s.speaker}: ${s.text.replace(/[“”"]/g, '').trim()}`)
}

describe('tách lời thoại', () => {
  it('nhận các kiểu ngoặc và gạch đầu dòng', () => {
    expect(said('Hắn nói: “Đi thôi!” Rồi cười.')).toEqual(['“Đi thôi!”'])
    expect(said('"Đi thôi." Hắn nói. "Mau lên."')).toEqual(['"Đi thôi."', '"Mau lên."'])
    expect(said('「Đi thôi」')).toEqual(['「Đi thôi」'])
    expect(said('”Đi thôi!” hắn nói')).toEqual(['”Đi thôi!”'])
    expect(said('- Đi thôi! - Hắn nói. - Mau lên!')).toEqual(['- Đi thôi!', '- Mau lên!'])
    expect(said('– Đi thôi – chỗ này nguy hiểm lắm.')).toEqual(['– Đi thôi – chỗ này nguy hiểm lắm.'])
  })

  it('ngoặc kép để nhấn mạnh không phải lời thoại', () => {
    expect(said('Cái gọi là “thiên tài” chỉ có vậy.')).toEqual([])
    expect(said('“Thiên tài” ở đây không hiếm.')).toEqual([])
  })

  it('không làm mất chữ nào', () => {
    for (const text of ['Hắn nói: “A!” Rồi “B.” thôi.', '- A - hắn nói - B', '“A', 'a “…” b.', '“…”', '* * *']) {
      expect(splitDialogue(text).map((p) => p.text).join('')).toBe(text)
    }
  })
})

describe('tìm người nói', () => {
  it('lời dẫn trước, sau và ở giữa', () => {
    expect(script(
      'Hôm ấy Lý Vân gặp Trần Bình An dưới chân núi.',
      'Lý Vân cười nói: “Đã lâu không gặp.”',
      '“Đúng là lâu thật.” Trần Bình An đáp. “Ngươi khỏe không?”',
      'Nghe Trần Bình An hỏi, Lý Vân gật đầu, nói: “Vẫn khỏe.”',
      'Trần Bình An quay sang Lý Vân hỏi:',
      '“Đi uống rượu chứ?”',
    )).toEqual([
      'Lý Vân: Đã lâu không gặp.',
      'Trần Bình An: Đúng là lâu thật.', 'Trần Bình An: Ngươi khỏe không?',
      'Lý Vân: Vẫn khỏe.',
      'Trần Bình An: Đi uống rượu chứ?',
    ])
  })

  it('đối đáp không ghi tên thì thay phiên nhau', () => {
    expect(script(
      'Trong quán, Lý Vân ngồi đối diện với Trần An.',
      '“Ngươi đến muộn.” Lý Vân nói.',
      '“Đường xa.” Trần An đáp.',
      '“Có mang theo đồ không?”',
      '“Có.”',
      '“Đưa đây.”',
    )).toEqual(['Lý Vân: Ngươi đến muộn.', 'Trần An: Đường xa.', 'Lý Vân: Có mang theo đồ không?', 'Trần An: Có.', 'Lý Vân: Đưa đây.'])
  })

  it('đại từ trỏ về người cùng giới, tên gọi tắt gộp vào tên đầy đủ', () => {
    const text = [
      'Trên cầu, thiếu nữ Tô Uyển Nhi đứng cạnh Trần Bình An. Nàng nhìn dòng nước.',
      '“Nước lạnh quá.” Nàng khẽ nói.',
      '“Về thôi.” Hắn đáp.',
      '“Được.” Lúc này Bình An mới cười, rồi Bình An nói tiếp: “Đi nào.”',
    ]
    expect(script(...text)).toEqual([
      'Tô Uyển Nhi: Nước lạnh quá.', 'Trần Bình An: Về thôi.', 'Trần Bình An: Được.', 'Trần Bình An: Đi nào.',
    ])
    expect(quickCast([text]).people.get('Tô Uyển Nhi')?.gender).toBe('f')
  })

  it('người bị gọi tên không phải người nói; cách gọi theo vai có giới và tuổi', () => {
    const text = ['Đêm đó Lý Vân tới gặp Trần An.', '“Lý Vân, ngươi điên rồi!”', '“Ta không điên.”', 'Bà lão run rẩy nói: “Các ngươi đi đi.”']
    expect(script(...text)[0]).not.toMatch(/^Lý Vân/)
    expect(script(...text)[1]).toBe('Lý Vân: Ta không điên.')
    expect(quickCast([text]).people.get('Bà lão')).toMatchObject({ gender: 'f', age: 'old' })
  })

  it('không rõ ai nói thì để trống tên, không đoán bừa', () => {
    expect(script('Trời tối dần.', '“Ai đó?”')).toEqual(['*: Ai đó?'])
  })

  it('chủ ngữ nằm ở vế trước, không lấy nhầm người bị tác động', () => {
    expect(script(
      'Đêm ấy Lục Trầm Chu gặp Bạch Tiểu Man ở trấn Thanh Khê.',
      'Bạch Tiểu Man chớp mắt, ghé tai Lục Trầm Chu thì thầm: “Bạn của ngươi à?”',
      'Lúc này Lục Trầm Chu mới nhìn Bạch Tiểu Man, lắc đầu: “Không quen.”',
    )).toEqual(['Bạch Tiểu Man: Bạn của ngươi à?', 'Lục Trầm Chu: Không quen.'])
    const cast = quickCast([['Hắn tới trấn Thanh Khê. Người trấn Thanh Khê nói: “Chào.”']])
    expect(cast.people.has('Thanh Khê')).toBe(false)
  })

  it('cùng tên nhưng khác giới là hai người; tên lạ thì giữ cả cách gọi', () => {
    const text = ['Chị Dậu đáp: “Vâng.”', 'Chị Dậu khóc: “Khổ quá!”', 'Hôm sau, chị Dậu gặp chị Dậu khác, chị Dậu cười.', 'Anh Dậu khuyên: “Thôi.”', 'Lão Mã hừ lạnh, nói: “Đi đi.”']
    expect(script(...text)).toEqual(['Dậu: Vâng.', 'Dậu: Khổ quá!', 'Anh Dậu: Thôi.', 'Lão Mã: Đi đi.'])
  })

  it('học chức danh hay gặp trong truyện; người lạ thì không gán bừa cho người khác', () => {
    const lines = ['Hôm ấy Lan đến gặp Lan. “Chào.” Lan nói.', ...['quát', 'gắt', 'thét'].flatMap((verb) => [`Lý trưởng ${verb}:`, '- Nộp sưu mau!']), 'Kẻ kia trừng mắt:', '- Cút!']
    expect(script(...lines).slice(1)).toEqual(['Lý trưởng: - Nộp sưu mau!', 'Lý trưởng: - Nộp sưu mau!', 'Lý trưởng: - Nộp sưu mau!', '*: - Cút!'])
  })

  it('chữ hay đứng đầu câu không bị tưởng là tên người', () => {
    const page = ['Đêm ấy Lục Trầm Chu đến quán. Hắn đặt ô xuống.', 'Lục Trầm Chu hỏi: “Đợi lâu chưa?”']
    const { people } = quickCast([page, page, page, page])
    expect([...people.keys()]).toEqual(['Lục Trầm Chu'])
    expect(people.get('Lục Trầm Chu')?.gender).toBe('m')
  })

  it('giọng điệu theo lời dẫn và dấu câu', () => {
    const tone = (text: string) => castDialogue([text], quickCast([[text]])).flat().find((s) => s.speaker)?.tone
    expect(tone('Hắn quát: “Cút.”')).toBe('shout')
    expect(tone('Hắn cười lạnh nói: “Vậy sao.”')).toBe('cold')
    expect(tone('“Suỵt.” Nàng thì thầm.')).toBe('whisper')
    expect(tone('“Nhanh lên!”')).toBe('excited')
    expect(tone('Hắn nói: “Ừ.”')).toBe('plain')
  })
})

it('chia câu theo lời thoại vẫn giữ đúng vị trí ký tự để tô sáng', () => {
  const html = '<p>Lý  Vân nói: “Đi  thôi! Nhanh.” Rồi <i>hắn</i> cười.</p><p>“Ừ.”</p>'
  const row = { bookId: 'a', index: 0, title: '', html }
  const sentences = chapterSentences(row, false, quickCast([['Hôm đó Lý Vân tới.', 'Lý Vân nói: “Đi  thôi! Nhanh.”']]))
  expect(sentences.map((s) => s.text)).toEqual(['Lý Vân nói:', '“Đi thôi!', 'Nhanh.”', 'Rồi hắn cười.', '“Ừ.”'])
  expect(sentences.map((s) => !!s.speaker)).toEqual([false, true, true, false, true])
  let at = 0
  for (const s of sentences) {
    expect(s.start).toBe(at)
    at = s.end
    expect(s.end - s.start).toBe(countChars(s.text))
  }
})

it('nhận giới tính của giọng máy; đổi giọng không vượt giới hạn của trình duyệt', () => {
  const make = (name: string, localService = true) => ({ name, lang: 'vi-VN', localService, voiceURI: name })
  expect(voiceGender(make('Microsoft Hoài My Online (Natural) - Vietnamese (Vietnam)'))).toBe('f')
  expect(voiceGender(make('Microsoft Nam Minh Online (Natural) - Vietnamese (Vietnam)'))).toBe('m')
  expect(voiceGender(make('Microsoft An - Vietnamese (Vietnam)'))).toBe('m')
  expect(voiceGender(make('Google Tiếng Việt'))).toBe('')
  const narrator = make('Microsoft An - Vietnamese (Vietnam)')
  for (const style of ['man', 'deep', 'oldMan', 'woman', 'low', 'oldWoman', 'child', 'narrator'] as const) {
    for (let slot = 0; slot < 12; slot++) {
      const plan = planVoice({ speaker: 'A', tone: 'shout' }, { narrator, voices: [narrator], roles: new Map([['A', { style, slot }]]), rate: 2.5, expression: 2 })
      expect(plan.pitch).toBeGreaterThanOrEqual(0)
      expect(plan.pitch).toBeLessThanOrEqual(2)
      expect(plan.rate).toBeLessThanOrEqual(3)
    }
  }
})
